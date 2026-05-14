# 02 — MCP Router (`apps/chat`)

Este documento descreve como `apps/chat` desempenha o papel de **MCP Root**:
descobre tools de múltiplos MCP Apps, expõe um catálogo unificado ao LLM e
roteia tool_calls de volta ao MCP correto. Pressupõe leitura de
[`01-overview.md`](./01-overview.md) — vocabulário (namespace, UI tool, server
tool, prefill) não é redefinido aqui.

## Papel do `apps/chat`

`apps/chat` é o único ponto de contato entre o `apps/web` e o LLM. No boot ele
lê `MCP_ENDPOINTS`, conecta em cada MCP App via Streamable HTTP, lista as tools
de cada um e monta um catálogo agregado prefixado por namespace. Esse catálogo
é convertido para o formato OpenAI/Databricks e enviado a cada turno de chat.
Quando o LLM emite um `tool_call`, o orchestrator decide entre devolver uma
**UI tool** ao web (com `ui_resource_uri` + `prefill` opcional) ou invocar uma
**server tool** via aggregator, injetar o resultado no histórico e continuar o
loop até obter um texto final.

Não há lógica de domínio no Root: ele não calcula TFG, não busca consultas e
não conhece o schema interno de nenhuma tool. Sua responsabilidade é
orquestração — descoberta, namespacing, roteamento, timeout, prefill e
auditoria. Falha em um MCP é tratada localmente (status `degraded`,
reconnect on demand); a sessão de chat segue servindo as tools dos MCPs que
estão de pé (fail-open).

## Componentes

### `McpAggregator`

Classe central de descoberta e roteamento. Conecta em cada endpoint, normaliza
a lista de tools (prefixando o namespace e detectando UI resource) e mantém um
mapa `namespace → Client`. Em `start()`, usa `Promise.allSettled` para que uma
falha em um endpoint não impeça os demais de subir. Cada endpoint que falha
fica com `status: 'degraded'` e `lastError` armazenado.

```ts
export class McpAggregator {
  private clients = new Map<string, Client>();
  private status = new Map<string, McpStatus>();
  private tools: AggregatedTool[] = [];
  // …
  async start(): Promise<void> {
    await Promise.allSettled(
      this.endpoints.map((ep) => this.connectAndList(ep)),
    );
  }
  async reconnect(namespace: string): Promise<void> { /* … */ }
  getTools(): AggregatedTool[] { /* … */ }
  getStatus(): McpStatus[] { /* … */ }
  async callTool(prefixedName: string, args: Record<string, unknown>): Promise<unknown> { /* … */ }
}
```

Citação: `apps/chat/src/mcp/aggregator.ts:44`.

### `McpEndpointConfig` + `parseMcpEndpoints`

A fonte da verdade dos endpoints é a variável `MCP_ENDPOINTS`, no formato
`ns=url,ns2=url2`. Não há hardcode no Root — adicionar um MCP App é só editar
o `.env` de `apps/chat`. O parser rejeita entradas mal formadas e proíbe
namespaces duplicados, falhando o boot antes que dois MCPs disputem o mesmo
prefixo.

```ts
export interface McpEndpointConfig {
  namespace: string;
  url: string;
}

export function parseMcpEndpoints(raw: string): McpEndpointConfig[] {
  // …valida ns=url, rejeita namespace duplicado
}
```

Exemplo de `.env`:

```
MCP_ENDPOINTS=forms=http://localhost:3001/mcp,consultations=http://localhost:3002/mcp
```

Citação: `apps/chat/src/mcp/endpoints-config.ts:6`.

### Namespacing `<ns>__<tool>`

Dois MCP Apps podem registrar tools com o mesmo nome (por exemplo, `list` em
domínios diferentes). Para evitar colisão no catálogo agregado, o aggregator
prefixa cada tool com o namespace declarado em `MCP_ENDPOINTS`, usando `__`
como separador (escolhido por ser raro em nomes de tool válidos).

O LLM vê apenas o nome prefixado e o passa de volta em `tool_call.function.name`.
O aggregator usa esse prefixo para resolver o MCP de destino e desfaz o
prefixo ao invocar `client.callTool` (o MCP App recebe o nome original).

Exemplo concreto: a tool `calculate_ckd_epi` em `apps/mcp-forms` (namespace
`forms`) entra no catálogo como `forms__calculate_ckd_epi`. O LLM emite
`tool_call` com esse nome; o aggregator extrai o namespace `forms`, encontra o
client, e invoca `callTool({ name: 'calculate_ckd_epi', arguments: … })` no MCP
de forms.

### `buildOpenAiToolsCatalog`

Converte `AggregatedTool[]` para o formato esperado pelo SDK OpenAI/Databricks
(`{ type: 'function', function: { name, description, parameters } }`), e anexa
duas chaves extras (`_ui_resource_uri`, `_mcp_url`) que o orchestrator usa
para diferenciar UI tool de server tool sem refazer lookup no aggregator.
Para UI tools, o campo `required` do schema é removido — é o workaround
estabelecido para que o LLM emita o tool_call mesmo sem ter todos os valores
(o form aceita preenchimento parcial).

```ts
export function buildOpenAiToolsCatalog(
  tools: AggregatedTool[],
): OpenAiToolSpec[] {
  return tools.map((t) => {
    let parameters = (t.inputSchema as Record<string, unknown> | undefined) ?? {
      type: 'object',
      properties: {},
    };
    if (t.uiResourceUri && parameters && typeof parameters === 'object') {
      const { required: _required, ...rest } = parameters as { required?: unknown };
      parameters = rest as Record<string, unknown>;
    }
    return {
      type: 'function',
      function: { name: t.name, description: t.description, parameters },
      _ui_resource_uri: t.uiResourceUri,
      _mcp_url: t.mcpUrl,
    };
  });
}
```

Citação: `apps/chat/src/chat/tools-catalog.ts:14`.

### `createChatHandler`

Loop principal do turno de chat. Lê o catálogo do aggregator, monta as
`apiMessages` injetando o `SYSTEM_PROMPT` (em `apps/chat/src/chat/orchestrator.ts:8`)
e itera até `config.maxToolCallsPerTurn` (default 5). Em cada iteração:

- chama `client.chat.completions.create` com `tools=catalog`;
- se a resposta não traz `tool_calls`, retorna o texto como `assistant_message`
  final e grava `audit { kind: 'chat_turn' }`;
- se a tool tem `_ui_resource_uri`, sai do loop e devolve ao web o assistant
  com `ui_resource_uri`, `mcp_url`, `tool_use_id` e `prefill` opcional
  (o turno será continuado na próxima request, depois que o form submeter);
- caso contrário, é server tool: chama `aggregator.callTool` com timeout de
  10s (`Promise.race`), serializa o resultado, empurra `role: 'assistant'`
  (com o tool_call) e `role: 'tool'` no histórico, grava
  `audit { kind: 'tool_call' }` e continua o loop.

Se o loop atinge o limite, retorna mensagem de fallback e grava
`finish_reason: 'aggregator_loop_limit'`.

Citação: `apps/chat/src/chat/orchestrator.ts:110`.

## Diagrama D2 — Aggregator lifecycle

```mermaid
flowchart TD
  E[ENV: MCP_ENDPOINTS] --> P[parseMcpEndpoints]
  P --> S[aggregator.start]
  S -->|Promise.allSettled| C[connectAndList por endpoint]
  C -->|sucesso| R[status=ready<br/>tools.push namespaced]
  C -->|falha| D[status=degraded<br/>lastError]
  R --> CT[callTool prefixed]
  D -.->|reconnect on demand| C
  CT -->|erro| D
```

## Diagrama D3 — Loop de tool-calls

```mermaid
sequenceDiagram
  participant Web
  participant Chat as apps/chat
  participant LLM as Databricks
  participant Forms as mcp-forms
  participant Consults as mcp-consultations

  Web->>Chat: POST /chat (messages)
  Chat->>LLM: chat.completions.create(tools=catalog)
  LLM-->>Chat: tool_call
  alt UI tool (_meta.ui.resourceUri)
    Chat-->>Web: assistant + ui_resource_uri + prefill
    Note over Web,Forms: web age como cliente MCP (@mcp-ui/client)
    Web->>Forms: readResource(uri)
    Forms-->>Web: HTML
    Note over Web: usuário preenche e submete
    Web->>Chat: POST /chat (tool_results)
    Chat->>LLM: continue com tool result
    LLM-->>Chat: texto final
  else Server tool
    Chat->>Consults: callTool via aggregator
    Consults-->>Chat: structuredContent
    Chat->>LLM: tool result + loop
    LLM-->>Chat: texto final
  end
  Chat-->>Web: assistant_message
```

## UI tool × Server tool

O critério é puramente declarativo, do lado do MCP App: presença de
`_meta.ui.resourceUri` (ou da forma achatada `_meta['ui/resourceUri']`) na
entry da tool retornada por `listTools`. O aggregator extrai esse valor em
`extractUiResourceUri` e o promove a campo de primeira classe em
`AggregatedTool.uiResourceUri`; o `buildOpenAiToolsCatalog` o repassa como
`_ui_resource_uri` no item do catálogo, e o `createChatHandler` consulta esse
metadata para decidir o ramo da execução.

```ts
function extractUiResourceUri(meta: unknown): string | undefined {
  if (!meta || typeof meta !== 'object') return undefined;
  const m = meta as Record<string, unknown>;
  const flat = m['ui/resourceUri'];
  if (typeof flat === 'string') return flat;
  const ui = m.ui;
  if (ui && typeof ui === 'object') {
    const r = (ui as Record<string, unknown>).resourceUri;
    if (typeof r === 'string') return r;
  }
  return undefined;
}
```

Citação: `apps/chat/src/mcp/aggregator.ts:31`.

## Degradação

Quando um MCP App está fora do ar no boot, `connectAndList` captura a
exceção, marca o `status` do namespace como `degraded` e armazena
`lastError`. Os outros MCPs continuam servindo normalmente — o catálogo do
LLM simplesmente não contém as tools do namespace caído.

Se a queda acontece após o boot (cliente já registrado, mas a conexão expira
ou o MCP é reiniciado), o fluxo é em duas fases:

1. **Fase 1 (call falha):** o `try/catch` em `callTool`
   (`aggregator.ts:142-156`) captura, deleta o client local, marca status
   `degraded`, propaga o erro ao caller.
2. **Fase 2 (próxima call ao mesmo namespace):** `clients.get(ns)` retorna
   `undefined`, o aggregator chama `reconnect(namespace)`
   (`aggregator.ts:68`) que limpa tools antigas e re-lista. Se a reconexão
   der certo, status volta a `ready`; se não, a call lança de novo e fica
   em loop de degradação.

No `createChatHandler`, exceções da tool são capturadas e injetadas como
`{ error: '…' }` no `role: 'tool'`, permitindo que o LLM reaja (geralmente
explicando ao usuário) em vez de derrubar o turno. A auditoria registra a
falha. A sessão segue.

## Prefill

Quando o LLM emite uma tool_call de UI tool, ele geralmente inclui em
`arguments` os valores que conseguiu extrair do prompt do usuário (o
`SYSTEM_PROMPT` instrui explicitamente isso). O `createChatHandler` parseia
esses argumentos com `parseToolArgs`, e — se houver chaves — chama
`sanitizePrefill(toolName, raw)`.

```ts
const sanitizers: Map<string, PrefillSanitizer> = new Map([
  [
    'forms__calculate_ckd_epi',
    (raw) =>
      validateCkdEpiInputsPartial(raw as Partial<CkdEpiInputs>) as Record<
        string,
        unknown
      >,
  ],
]);
```

Citação: `apps/chat/src/chat/prefill-sanitizers.ts:19`.

A sanitização é por tool: cada UI tool registra um validador parcial que
preserva apenas os campos cujo valor e tipo passam na validação de domínio
(implementada em `@mcp-forms/shared`). Campos inválidos ou desconhecidos são
silenciosamente descartados — o orchestrator **nunca** chuta valores. Se
algum sanitizador lançar (defensivo — os atuais não lançam, mas o catch
existe para futuras adições), o orchestrator captura e grava
`audit { kind: 'prefill_sanitize_failed' }` e devolve a UI tool **sem**
prefill (o form abre vazio).

No caminho feliz, o resultado saneado vira o campo `prefill` na
`ChatAssistantMessage`. O audit entry `prefill_applied` registra `raw`,
`sanitized` e `dropped_fields` para diagnóstico — útil para entender quando
o LLM extrai valores que o validador rejeita.

## Próximo

Para o lado oposto da conexão — como um MCP App é estruturado, como expõe
tools e UI resources, e como participa do audit — veja
[`03-mcp-app.md`](./03-mcp-app.md).
