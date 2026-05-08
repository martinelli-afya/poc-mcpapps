# Design — Múltiplos servidores MCP por domínio

**Status:** Draft v1
**Data:** 2026-05-08
**Predecessor:** `docs/superpowers/spec/2026-05-05_mcp_form.md` (POC com 1 MCP único)

---

## 1. Contexto e motivação

A POC atual (CKD-EPI funcional end-to-end) prova que MCP Apps é viável na nossa stack. Em apresentação, surgiu a pergunta: a empresa pretende oferecer **vários servidores MCP**, um por domínio funcional, e que cada cliente conecte apenas aos MCPs que utiliza — não um monólito com tudo.

O hoje:
- 1 monorepo, 1 `apps/server` único, que mistura **MCP server** (tool/resource) + **chat orchestrator** (LLM via Databricks).
- Tools/resources do MCP são lidos in-process pelo orchestrator via `_registeredTools` do SDK.
- Web app conecta a 1 endpoint `/mcp` cacheado em `apps/web/src/mcp/client.ts`.

O alvo:
- N MCPs independentes, cada um responsável por um domínio.
- Chat orchestrator vira **agregador** — atua como cliente MCP de múltiplos servidores remotos e expõe o catálogo unificado ao LLM.
- Validamos a visão com 2 MCPs: o atual (`mcp-forms`) e um novo (`mcp-consultations`, histórico clínico do paciente).

## 2. Objetivos

1. **Decompor** `apps/server` em `apps/chat` + `apps/mcp-forms` sem regressão funcional.
2. **Criar** `apps/mcp-consultations` como segundo MCP, exercitando um domínio sem UI (texto puro).
3. **Estabelecer** `packages/mcp-runtime` como base reutilizável para criar MCPs novos com pouco boilerplate.
4. **Implementar agregação** no chat: conexão a N MCPs remotos, catálogo unificado, roteamento de `tool_call` por namespace.
5. **Manter** o fluxo MCP Apps puro ponta a ponta — a web continua consumindo `@mcp-ui/client` e conecta diretamente ao MCP que serve cada `ui_resource_uri`.

## 3. Não-objetivos

- Autenticação/autorização entre web/chat/MCPs (segue assumindo trust boundary interno).
- Multi-tenancy real (cada cliente com lista própria de MCPs habilitados via algum painel). A POC trabalha com lista estática via env.
- Deploy real — Dockerfiles, Kubernetes, etc. Foco em dev workflow + topologia coerente com a visão de produção.
- Substituir a fonte de dados do MCP de consultas por API/DB real (ficamos em fixture JSON in-memory).
- Renomear o repositório (continua `mcp-forms`).

## 4. Decisões-chave

### 4.1 Modelo de entrega
**Servidores remotos por domínio.** Cada MCP roda como serviço HTTP independente. O produto/chat conecta aos endpoints habilitados para o cliente. Nada é instalado na máquina do usuário.

### 4.2 Como a web consome múltiplos MCPs (escolhida: A)
Web mantém **um cliente MCP por servidor**, em cache `Map<mcp_url, Client>`. O `/chat` retorna `mcp_url` junto com `ui_resource_uri` em cada resposta que dispara UI. O `<UIResourceRenderer>` recebe o cliente certo.

Alternativas descartadas:
- **B (chat como proxy MCP único):** anula a propriedade que motivou o redesign — separação real entre MCPs. Vira fachada.
- **C (HTML inline pelo chat, sem cliente MCP na web):** abandona `@mcp-ui/client`, perde DX e aderência ao padrão validado na POC anterior.

### 4.3 Topologia de processos
Cada componente é um processo separado, cada MCP em sua porta. `bun run dev` na raiz sobe os 4 em paralelo via `concurrently` (já presente).

### 4.4 Origem dos dados do MCP de consultas
Fixture JSON in-memory (`fixtures/consultations.json`), com schema validado por Zod no boot. Suficiente para POC; troca por adapter real fica isolada num único módulo (`ConsultationsRepo`).

### 4.5 Namespacing de tools
Tools expostas ao LLM são prefixadas pelo namespace do MCP: `forms__calculate_ckd_epi`, `consultations__list_patient_consultations`. Evita colisão e dá ao LLM uma pista do domínio.

O prefixo existe **apenas na fronteira chat ↔ LLM**. O orchestrator desempacota `<ns>__<tool>` ao receber o `tool_call`, identifica o `Client` do MCP correspondente, e faz `tools/call(<tool>, …)` (sem prefixo) no MCP. Os MCPs nunca veem nomes prefixados.

## 5. Arquitetura

### 5.1 Estrutura do monorepo (alvo)

```
mcp-forms/
├── apps/
│   ├── chat/                  :3000  ← orchestrator LLM, agregador MCP client
│   ├── mcp-forms/             :3001  ← MCP de formulários clínicos
│   ├── mcp-consultations/     :3002  ← MCP de histórico de consultas
│   └── web/                   :5174  ← chat UI
├── packages/
│   ├── shared/                       ← tipos cross-domain
│   ├── mcp-runtime/                  ← util comum: bootstrap Elysia + transport + audit
│   └── forms/ckd-epi/                ← form React (inalterado)
└── scripts/
    └── build-forms.ts                ← copia bundles para apps/mcp-forms/resources/
```

### 5.2 Diagrama de conexões

```
┌──────────────┐     POST /chat      ┌──────────────┐
│   web :5174  │ ──────────────────▶ │  chat :3000  │
│              │                     │              │
│ MCP client   │ ── /mcp ──┐         │ MCP clients  │
│  cache       │           │         │  (forms,     │
│ (per URL)    │           │         │   consults)  │
└──────────────┘           │         └──────┬───────┘
        │                  │                │
        │                  │       /mcp     │   /mcp
        │                  ▼                ▼
        │          ┌──────────────┐  ┌──────────────────┐
        └────────▶ │ mcp-forms    │  │ mcp-consultations│
                   │   :3001      │  │   :3002          │
                   └──────────────┘  └──────────────────┘
```

A web fala HTTP com o chat (`/chat`) e MCP/JSON-RPC com o(s) MCP(s) que servem UI resources do turno atual. O chat fala MCP/JSON-RPC com **todos** os MCPs configurados.

## 6. Componentes

### 6.1 `packages/mcp-runtime` (novo)

Exports principais:
- `createMcpApp({ name, version, registerTools, registerResources, port, corsOrigins })` — devolve um `Elysia` com `/health` e `/mcp` montados, CORS configurado.
- `createAuditLogger({ filePath })` — extraído do atual `apps/server/src/audit/logger.ts` sem mudanças funcionais.
- Re-exports de tipos úteis do SDK (`McpServer`, helpers do `@modelcontextprotocol/ext-apps/server`) para que MCPs novos não dependam diretamente do SDK.

Sem isso, criar um terceiro MCP recopia ~80 linhas de boilerplate. É o que torna o exercício de criar um novo MCP barato.

### 6.2 `apps/mcp-forms` (refatoração de `apps/server`)

- Move `src/mcp/`, `src/domain/`, `src/audit/`, `resources/` do atual `apps/server` para cá.
- `src/index.ts` reescrito com `createMcpApp({...})`, ~15 linhas.
- Continua expondo: tool `calculate_ckd_epi` + resource `ui://forms/ckd-epi/v1`. Sem mudança de contrato externo.
- Audit log: `audit-logs/forms.ndjson`.

### 6.3 `apps/mcp-consultations` (novo)

**Tools (texto puro, sem UI):**
- `list_patient_consultations({ patient_id, since?, until?, limit? })` — retorna array de consultas resumidas: `id`, `data`, `especialidade`, `profissional`, `motivo`.
- `get_consultation_details({ consultation_id })` — retorna detalhes completos: anamnese, hipóteses, conduta, prescrições.

**Fixture:** `fixtures/consultations.json` — ~10 consultas em 2-3 pacientes, dados sintéticos plausíveis (sem PII real). Schema validado por Zod no startup; fixture inválida derruba o boot.

**Domain:** `src/domain/consultations-repo.ts` define interface `ConsultationsRepo` com impl `InMemoryConsultationsRepo` lendo a fixture. Em produção, troca-se a impl por adapter de API/DB sem tocar nos tools.

Audit log: `audit-logs/consultations.ndjson`.

### 6.4 `apps/chat` (refatoração + agregação)

**Novidade:** `src/mcp/aggregator.ts`. No startup:
1. Lê `MCP_ENDPOINTS` do env.
2. Para cada endpoint, abre 1 `Client` via `StreamableHTTPClientTransport` (em paralelo via `Promise.allSettled`).
3. Faz `tools/list` em cada um, monta catálogo unificado:
   ```ts
   interface AggregatedTool {
     name: string;              // ex.: "forms__calculate_ckd_epi"
     mcp_namespace: string;     // ex.: "forms"
     mcp_url: string;           // ex.: "http://localhost:3001/mcp"
     description: string;
     inputSchema: unknown;      // Zod/JSON schema do MCP de origem
     ui_resource_uri?: string;  // presente se a tool é UI
   }
   ```
4. Falhas individuais não derrubam o chat: MCPs indisponíveis ficam marcados `degraded`, ausentes do catálogo. Reconexão lazy na próxima `tools/call`.

**Refatorado:** `src/chat/tools-catalog.ts` deixa de ler `_registeredTools` in-process; consome o catálogo do agregador. Tool names são prefixados pelo namespace (`<ns>__<tool>`).

**Refatorado:** `src/chat/orchestrator.ts`. Quando o LLM emite `tool_call`:
- Se a tool tem `ui_resource_uri` → devolve metadata para a web (formato atual + `mcp_url`).
- Se não tem `ui_resource_uri` → executa server-side: faz `tools/call` no `Client` do MCP correto, injeta resultado como `role:tool`, re-chama o LLM. Loop limitado a `MAX_TOOL_CALLS_PER_TURN` (default 5).

**`/chat` response shape (mudança aditiva):**
```ts
interface ChatAssistantMessage {
  role: 'assistant';
  content: string;
  ui_resource_uri?: string;
  mcp_url?: string;            // NOVO: presente sempre que ui_resource_uri estiver
  tool_use_id?: string;
  tool_name?: string;
}
```

Audit log: `audit-logs/chat.ndjson` com turno do LLM, lista de tool calls executadas (namespace + duração), `finish_reason`, `usage`. Não duplica o que o MCP já loga; registra só a coordenação.

### 6.5 `apps/web` (mudança mínima)

- `src/mcp/client.ts` vira `getMcpClient(mcpUrl: string)` com cache `Map<string, Promise<Client>>`. Cada URL nova abre 1 conexão; subsequentes reutilizam.
- `App.tsx` / reducer: ao receber `assistant_message` com `ui_resource_uri`, chama `getMcpClient(mcp_url)` antes de passar pro `<UIResourceRenderer>`.
- Demais componentes (`ChatLayout`, `ChatInput`, etc.) não mudam.

## 7. Fluxos end-to-end

### 7.1 UI flow — calcular CKD-EPI (multi-MCP)

1. Web → `POST /chat` com "calcular CKD-EPI".
2. Chat envia ao LLM o catálogo agregado: `forms__calculate_ckd_epi`, `consultations__list_patient_consultations`, `consultations__get_consultation_details`.
3. LLM emite `tool_call(forms__calculate_ckd_epi, {})`.
4. Chat reconhece UI tool, responde:
   ```json
   {
     "assistant_message": {
       "role": "assistant",
       "content": "Abrindo formulário…",
       "ui_resource_uri": "ui://forms/ckd-epi/v1",
       "mcp_url": "http://localhost:3001/mcp",
       "tool_use_id": "tu_…",
       "tool_name": "forms__calculate_ckd_epi"
     }
   }
   ```
5. Web: `getMcpClient("http://localhost:3001/mcp")` (cria conexão na primeira chamada). Renderiza `<UIResourceRenderer client={client} uri="ui://forms/ckd-epi/v1" />`.
6. Form submete via `app.callTool('calculate_ckd_epi', …)` — vai direto para `mcp-forms`.
7. Resultado volta ao form; web injeta no histórico; próximo turno o LLM já tem contexto.

### 7.2 No-UI flow — listar consultas (novo)

1. Web → `POST /chat`: "quais foram as últimas consultas do paciente 123?".
2. Chat envia catálogo agregado. LLM emite `tool_call(consultations__list_patient_consultations, {patient_id: "123", limit: 5})`.
3. Chat detecta ausência de `ui_resource_uri` → executa server-side: `tools/call('list_patient_consultations', …)` no `Client` de `mcp-consultations`.
4. Resultado (array JSON) é injetado como `role:tool` na próxima mensagem ao LLM.
5. Chat re-chama LLM; agora ele responde em texto: "Encontrei 5 consultas: …".
6. Resposta vai pra web como `assistant_message` normal (sem `ui_resource_uri`).
7. Loop até o LLM responder sem mais `tool_calls` ou bater `MAX_TOOL_CALLS_PER_TURN`.

### 7.3 Degradação — chat sem nenhum MCP

`MCP_ENDPOINTS` vazio → catálogo vazio → LLM responde só em texto. Útil para isolar bugs do orchestrator.

### 7.4 Degradação — MCP cai durante o chat

Tentativa de `tools/call` falha (após 1 retry de reconexão) → chat injeta `role:tool` com `{error: "service unavailable", namespace}` na próxima mensagem ao LLM. LLM se vira para responder ou desistir. Não derruba o request inteiro.

## 8. Erros e observabilidade

### 8.1 Configuração

`apps/chat/.env`:
```
DATABRICKS_TOKEN=…
DATABRICKS_BASE_URL=…
DATABRICKS_MODEL=databricks-claude-sonnet-4
PORT=3000
MCP_ENDPOINTS=forms=http://localhost:3001/mcp,consultations=http://localhost:3002/mcp
MAX_TOOL_CALLS_PER_TURN=5
```

Cada MCP tem `.env` próprio (só `PORT` e secrets futuros). `mcp-runtime` valida envs no boot e falha cedo.

### 8.2 Bootstrap do agregador

- Conexão a cada endpoint em paralelo (`Promise.allSettled`).
- Falha individual: warning no log, MCP marcado `degraded`, **chat sobe mesmo assim**.
- `GET /health` no chat retorna:
  ```json
  {
    "ok": true,
    "mcps": [
      {"namespace": "forms", "status": "ready"},
      {"namespace": "consultations", "status": "degraded", "last_error": "ECONNREFUSED"}
    ]
  }
  ```
- Reconexão lazy: ao receber `tools/call` para MCP `degraded`, tenta reconectar uma vez antes de falhar.

### 8.3 Taxonomia de erros

| Erro | Origem | Tratamento |
|---|---|---|
| `mcp_unavailable` | MCP não responde no `tools/call` | LLM recebe `role:tool` com `{error, namespace}`. |
| `tool_invalid_args` | Zod do MCP rejeita | Erro estruturado já volta pelo SDK. |
| `tool_timeout` | `tools/call` excede 10s | Cancelado, `role:tool` com `{error: "timeout"}`. |
| `aggregator_loop_limit` | Bateu `MAX_TOOL_CALLS_PER_TURN` | Encerra a volta com mensagem "não consegui completar o pedido nesta interação". |

### 8.4 Auditoria

- Cada MCP escreve seu próprio `audit-logs/<namespace>.ndjson` (replicação do padrão atual). Mantém isolamento — cada MCP é dono do seu log e poderia ser deployado independente.
- `apps/chat` escreve `audit-logs/chat.ndjson` com a coordenação (turno do LLM, tool calls executadas com namespace + duração, `finish_reason`, `usage`). Não duplica o que cada MCP já registrou.

### 8.5 CORS

`mcp-runtime` adiciona, por padrão em dev, CORS para `http://localhost:5174` (web) e `http://localhost:3000` (chat). Em produção, lista vai por env.

## 9. Testes

### 9.1 `packages/mcp-runtime`
- Unit: `createMcpApp` monta `/health` e `/mcp` corretamente; `createAuditLogger` escreve NDJSON válido. Reaproveita testes existentes do `apps/server`.

### 9.2 `apps/mcp-forms`
- Mantém testes atuais (cálculo CKD-EPI, validação de bundle real). Única mudança: imports passam a vir de `@mcp-forms/mcp-runtime`.

### 9.3 `apps/mcp-consultations`
- Unit: `InMemoryConsultationsRepo` retorna fixture corretamente, filtra por `since/until`, respeita `limit`.
- Integration: subir o MCP, fazer `tools/call('list_patient_consultations', …)` via cliente MCP real, asserir shape de retorno. Cobre os 2 tools.
- Boot: fixture inválida derruba o startup (teste de fail-fast).

### 9.4 `apps/chat`
- Unit: `aggregator` com `Client`s mockados — `Promise.allSettled` lida com 1 falha sem derrubar o restante; namespacing aplica prefixo correto; reconexão lazy.
- Integration (com `MOCK_LLM=1`): subir 2 MCPs reais (`mcp-forms` + `mcp-consultations`) + `chat`; mandar `/chat` que dispara cada cenário (UI tool, no-UI tool, MCP indisponível) e asserir resposta. Estende o `MOCK_LLM` atual para emitir `tool_call` de `consultations__list_patient_consultations` quando vê "consultas" no input.

### 9.5 `apps/web`
- E2E Playwright (existente): roundtrip CKD-EPI continua passando, agora com 2 MCPs no ar.
- E2E novo: usuário pergunta sobre consultas → LLM mock invoca tool no-UI → resposta de texto aparece com dados da fixture.

## 10. Critérios de sucesso

- **Funcional:** ambos os fluxos (UI e no-UI) funcionam end-to-end com `bun run dev` na raiz subindo `chat` + `mcp-forms` + `mcp-consultations` + `web`.
- **Não-regressão:** roundtrip CKD-EPI continua passando como hoje (mesma UX no chat).
- **Arquitetural:** adicionar um terceiro MCP hipotético (ex.: `mcp-prescriptions`) custa < 1 dia-pessoa a partir de `mcp-runtime` + cópia de `mcp-consultations` como template.
- **Resiliência:** matar `mcp-consultations` enquanto `chat` está no ar não derruba o chat; `/health` reporta corretamente; ao subir o MCP de volta, próxima `tools/call` reconecta.
- **Testes:** `bun --filter '*' test` verde em todos os workspaces; e2e Playwright cobre os dois fluxos.
- **DX:** desenvolvedor escreve um MCP novo importando `mcp-runtime`, registra tools/resources, e tem `/mcp` + `/health` funcionando sem reescrever boilerplate.

## 11. Riscos

| Risco | Severidade | Mitigação |
|---|---|---|
| Reorganização do monorepo introduz regressão silenciosa no fluxo CKD-EPI | Média | E2E Playwright atual roda em CI antes de mergear; smoke test manual após refactor. |
| `MCP_ENDPOINTS` parsing frágil (formato `ns=url,ns=url`) | Baixa | Testes unitários do parser; falha de parse derruba boot com mensagem clara. |
| LLM confunde-se com tool names prefixados (`forms__…`) | Baixa | Descrição da tool pelo MCP de origem é preservada; few-shots no system prompt se necessário. |
| CORS quebra integração web ↔ MCP em dev | Baixa-Média | `mcp-runtime` configura CORS por padrão; documentado no README de cada MCP. |
| Loop infinito de tool calls (LLM teimando) | Média | `MAX_TOOL_CALLS_PER_TURN` (default 5) + audit log de toda volta. |
| Reconexão lazy mascara bugs de transporte | Baixa | Health endpoint reporta `degraded` + `last_error`; logs estruturados de cada tentativa. |

## 12. Questões em aberto

- **Lista dinâmica de MCPs:** num futuro próximo, a lista de MCPs habilitados virá de um painel/banco de dados (multi-tenant). Por ora, env é suficiente — quando vier, o `aggregator` recebe um provedor (function injetada) ao invés de ler `process.env`.
- **Discovery automático:** vale ter um `MCP_REGISTRY_URL` que devolve a lista? Decisão fora desta POC.
- **Versionamento de tools entre MCPs:** se dois MCPs diferentes evoluírem o mesmo tool name no futuro (improvável dado o namespacing, mas possível em variantes), qual a política? Open.
- **Resource URIs duplicados:** dois MCPs podem expor `ui://...` com a mesma URI? Precisa ser único por endpoint, mas o que acontece globalmente? A web hoje usa `(mcp_url, uri)` como chave implícita — ok para POC.

---

## Apêndice A — Mapa de mudanças vs. estado atual

| Caminho atual | Destino |
|---|---|
| `apps/server/src/mcp/**` | `apps/mcp-forms/src/mcp/**` |
| `apps/server/src/domain/**` | `apps/mcp-forms/src/domain/**` |
| `apps/server/src/audit/**` | `packages/mcp-runtime/src/audit/**` (extraído) + reusado em `apps/mcp-forms` e `apps/mcp-consultations` |
| `apps/server/src/http/routes.ts` | dividido: parte MCP vai pro `mcp-runtime`; parte chat vai pro `apps/chat/src/http/routes.ts` |
| `apps/server/src/chat/**` | `apps/chat/src/chat/**` (com `tools-catalog` reescrito sobre o aggregator) |
| `apps/server/src/index.ts` | dividido em `apps/mcp-forms/src/index.ts` e `apps/chat/src/index.ts` |
| `apps/server/resources/` | `apps/mcp-forms/resources/` |
| `scripts/build-forms.ts` | atualizado para escrever em `apps/mcp-forms/resources/` |
| `apps/server/` | removido após migração |
