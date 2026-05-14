# 03 — Anatomia de um MCP App

Este documento descreve o **lado servidor** da arquitetura: como um MCP App é
estruturado, como expõe tools e (opcionalmente) UI resources, e como participa
do audit. Pressupõe leitura de [`01-overview.md`](./01-overview.md) e
[`02-mcp-router.md`](./02-mcp-router.md). Vocabulário (namespace, UI tool,
server tool, prefill) não é redefinido aqui.

## Visão

Cada **MCP App** é um serviço HTTP autônomo que registra **tools** (executáveis
pelo LLM) e, opcionalmente, **resources** (em geral HTML de UI tool). Roda em
porta dedicada, com seu próprio `.env`, testes e log de auditoria. A camada
comum de boot — Elysia, CORS, transporte MCP Streamable HTTP, audit logger — é
fornecida por `@mcp-forms/mcp-runtime`; o app só precisa registrar suas tools e
chamar `app.listen()`.

A separação tem dois efeitos práticos: (1) a lógica de domínio mora em
`src/domain/` e é testada sem depender do transporte; (2) o boilerplate
HTTP/MCP some — `apps/mcp-consultations/src/index.ts` tem 31 linhas e
`apps/mcp-forms/src/index.ts` tem 24 linhas, contando imports.

## Estrutura comum

```
apps/mcp-<dominio>/
  src/
    config.ts       ← env + porta
    domain/         ← lógica pura, testável
    mcp/
      server.ts     ← buildMcpServer (composição, opcional)
      tools/        ← register*Tool por tool
      resources/    ← register*Resource (UI tools, opcional)
    index.ts        ← createMcpApp + listen
  audit-logs/       ← criado em runtime, gitignored
  tests/
```

- `config.ts` lê variáveis de ambiente (porta, caminhos de fixture, audit log)
  e expõe um objeto `config` tipado.
- `domain/` concentra cálculo/persistência puros — sem `McpServer`, sem Elysia,
  sem `audit`. Testes unit em `tests/` exercitam `domain/` diretamente.
- `mcp/` é a camada de adaptação ao protocolo: cada tool em `tools/`, cada
  resource em `resources/`, e (quando útil) um `server.ts` que compõe tudo num
  `McpServer` reusável (útil para os testes de integração).
- `index.ts` é o entrypoint: cria audit, chama `createMcpApp`, faz `listen`.

## `packages/mcp-runtime`

A runtime expõe três símbolos públicos
(`packages/mcp-runtime/src/index.ts:1`):

- **`createMcpApp(options)`** — monta a instância Elysia, aplica CORS quando
  `corsOrigins` é informado, registra `GET /health`, chama
  `registerResources` e `registerTools` no `McpServer` e anexa o transporte
  MCP em `POST /mcp` via `mountMcpRoute`. Devolve o `app` Elysia pronto para
  `.listen()`. Assinatura em
  `packages/mcp-runtime/src/app/create-mcp-app.ts:22`; export em
  `packages/mcp-runtime/src/index.ts:11`.
- **`createAuditLogger({ filePath })`** — logger NDJSON file-based serializado
  (uma fila interna evita interleaving de linhas). Cada tool chama
  `audit.write({ kind, ... })` com um timestamp ISO automaticamente prefixado.
  Implementação em `packages/mcp-runtime/src/audit/logger.ts:23`; export em
  `packages/mcp-runtime/src/index.ts:2`.
- **`mountMcpRoute(app, server)`** — anexa o transporte
  `WebStandardStreamableHTTPServerTransport` em `POST /mcp`, modo stateless
  (uma instância de transporte por requisição). Definição em
  `packages/mcp-runtime/src/transport.ts:22`; export em
  `packages/mcp-runtime/src/index.ts:8`.

O uso completo em `apps/mcp-consultations/src/index.ts:15-26`:

```ts
const audit = createAuditLogger({ filePath: config.auditLogPath });

const app = await createMcpApp({
  name: 'mcp-consultations',
  version: '0.1.0',
  audit,
  corsOrigins: ['http://localhost:5174', 'http://localhost:3000'],
  registerTools: (server) => {
    registerListPatientConsultations(server, repo, audit);
    registerGetConsultationDetails(server, repo, audit);
  },
});
```

## Server tool vs UI tool

| | Server tool | UI tool |
|---|---|---|
| Onde executa | Servidor MCP | Web (form HTML) + servidor (cálculo) |
| Inputs | Args do LLM | Args do LLM (prefill) + valores do usuário |
| Output ao LLM | `structuredContent` | Resultado do form após submit |
| Marcador | nenhum | `_meta.ui.resourceUri` na tool |
| Exemplo | `consultations__list_patient_consultations` | `forms__calculate_ckd_epi` |

Server tool é o default: a tool é função pura do ponto de vista do LLM
(args → resultado) e basta declará-la com `server.tool(...)`. Escolha UI tool
quando o LLM não consegue capturar os inputs com confiança apenas pelo prompt
— por exemplo: muitos campos, validação clínica explícita (faixas, unidades),
ou necessidade de confirmação humana antes do cálculo. A UI tool é declarada
com `registerAppTool` e o marcador `_meta: { ui: { resourceUri: ... } }`, e
exige um resource HTML associado.

## Exemplo: server-only MCP App

Snippet de `apps/mcp-consultations/src/index.ts:15-30` — sem
`registerResources`, apenas tools puras:

```ts
const audit = createAuditLogger({ filePath: config.auditLogPath });

const app = await createMcpApp({
  name: 'mcp-consultations',
  version: '0.1.0',
  audit,
  corsOrigins: ['http://localhost:5174', 'http://localhost:3000'],
  registerTools: (server) => {
    registerListPatientConsultations(server, repo, audit);
    registerGetConsultationDetails(server, repo, audit);
  },
});

app.listen(config.port, ({ port }) => {
  console.log(`mcp-consultations listening on :${port}`);
});
```

O `repo` é injetado a partir de `domain/` — o handler da tool não conhece
fonte de dados, apenas a interface `ConsultationsRepo`.

## Exemplo: MCP App com UI tool

Snippet de `apps/mcp-forms/src/index.ts:6-19` — `registerResources` e
`registerTools` lado a lado:

```ts
const audit = createAuditLogger({ filePath: config.auditLogPath });

const app = await createMcpApp({
  name: 'mcp-forms',
  version: '0.1.0',
  audit,
  corsOrigins: ['http://localhost:5174', 'http://localhost:3000'],
  registerResources: async (server) => {
    await registerCkdEpiFormResource(server);
  },
  registerTools: (server) => {
    registerCalculateCkdEpiTool(server, audit);
  },
});
```

A URI canônica do resource é `ui://<ns>/<form-name>/v1` (no exemplo,
`ui://forms/ckd-epi/v1`, definida em
`apps/mcp-forms/src/mcp/resources/ckd-epi-form.ts:7`). O bundle HTML mora em
`apps/mcp-<dominio>/resources/<form>.html`, gerado a partir do React em
`packages/forms/<form>/` pelo `scripts/build-forms.ts`. A tool referencia a
URI em seu `_meta.ui.resourceUri`
(`apps/mcp-forms/src/mcp/tools/ckd-epi.ts:36`), e o aggregator do Root usa
esse metadata para entregar `ui_resource_uri` ao web no momento do
`tool_call` (ver `02-mcp-router.md`).

## Diagrama D4 — Anatomia

```mermaid
flowchart TD
  I[index.ts] --> CA[createMcpApp<br/>mcp-runtime]
  CA --> RT[registerTools]
  CA --> RR[registerResources<br/>opcional]
  RT --> T1[tool 1<br/>Zod + audit]
  RT --> T2[tool 2<br/>Zod + audit]
  RR --> R1[ui resource HTML]
  CA --> L[Elysia .listen<br/>porta dedicada]
  L --> HTTP[Streamable HTTP /mcp]
```

## Diagrama D5 — UI tool flow detalhado

```mermaid
sequenceDiagram
  participant LLM
  participant Chat as apps/chat
  participant Web as apps/web
  participant MCP as mcp-forms

  LLM->>Chat: tool_call forms__calculate_ckd_epi(args)
  Chat-->>Web: ui_resource_uri + prefill
  Note over Web,MCP: web age como cliente MCP (@mcp-ui/client)
  Web->>MCP: readResource(ui://forms/ckd-epi/v1)
  MCP-->>Web: HTML bundle
  Note over Web: ToolUiBlock + UIResourceRenderer
  Web->>MCP: callServerTool(forms__calculate_ckd_epi, values)
  MCP-->>Web: structuredContent (eGFR, stage)
  Web->>Chat: POST /chat (tool_results)
  Chat->>LLM: tool result
  LLM-->>Chat: texto final
```

## Schema + audit em cada handler

Toda tool de um MCP App segue o mesmo padrão: schema Zod declarado fora do
handler, handler async que valida/processa e grava um audit entry antes de
retornar. Exemplo em
`apps/mcp-consultations/src/mcp/tools/list-patient-consultations.ts:24` e
`:37`:

```ts
server.tool(
  'list_patient_consultations',
  '…descrição…',
  inputSchema,
  async (raw) => {
    const args = raw as { patient_id: string; /* … */ };
    const items = repo.list(args);
    await audit.write({
      kind: 'tool_call',
      tool: 'list_patient_consultations',
      inputs: args,
      status: 'ok',
      count: items.length,
    });
    return { content: [/* … */], structuredContent: { items } };
  },
);
```

Convenções importantes:

- `inputSchema` é um objeto `{ field: z.X() }` (não um `z.object(...)`) — é o
  formato que `server.tool` espera. As descrições do Zod (`.describe(...)`)
  são lidas pelo LLM via `listTools`, então use-as para guiar a extração de
  argumentos.
- O handler sempre passa por `audit.write`, mesmo no caminho de erro
  (`status: 'invalid_input'`, `status: 'error'`, etc.) — ver
  `apps/mcp-forms/src/mcp/tools/ckd-epi.ts:42` para o ramo de erro.
- O resultado tem `content` (texto humano para o LLM citar) e
  `structuredContent` (JSON tipado que o LLM pode encadear em outra tool).

UI tools usam `registerAppTool` em vez de `server.tool` para emitir
`_meta.ui.resourceUri` no listing — ver
`apps/mcp-forms/src/mcp/tools/ckd-epi.ts:25`.

## Auditoria

O audit é um arquivo NDJSON: uma linha JSON por evento. O arquivo de log
fica em `apps/<app>/audit-logs/<ns>.ndjson` por convenção, onde `<ns>` é o
namespace curto (`forms`, `consultations`) definido em `config.auditLogPath`
de cada app — concretamente, `apps/mcp-forms/audit-logs/forms.ndjson` e
`apps/mcp-consultations/audit-logs/consultations.ndjson`. Pode ser
sobrescrito via `AUDIT_LOG_PATH` no `.env` do app. Cada entry tem
`timestamp` ISO automático e um campo `kind`; os kinds reconhecidos pelo
tipo
`AuditEntry` são `tool_call`, `chat_turn`, `error`, `prefill_applied` e
`prefill_sanitize_failed` (`packages/mcp-runtime/src/audit/logger.ts:4`).
Nem todos são emitidos por MCP Apps — `chat_turn`, `prefill_applied` e
`prefill_sanitize_failed` são do MCP Root; o que um MCP App grava é
tipicamente `tool_call` (sucesso/erro) e eventualmente `error`.

O diretório `audit-logs/` é gitignored e criado on demand pelo logger
(`logger.ts:34`). A escrita é serializada por uma promise queue interna
(`logger.ts:24-29`), então linhas nunca aparecem entrelaçadas mesmo sob
concorrência.

## Próximo

Para criar um novo MCP App passo a passo — scaffolding, registro no Root e
boas práticas iniciais — siga para
[`04-adding-mcp-app.md`](./04-adding-mcp-app.md).
