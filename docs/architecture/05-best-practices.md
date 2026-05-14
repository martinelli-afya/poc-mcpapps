# 05 — Boas práticas e decisões

Este documento fecha o conjunto. Pressupõe leitura de
[`01-overview.md`](./01-overview.md), [`02-mcp-router.md`](./02-mcp-router.md),
[`03-mcp-app.md`](./03-mcp-app.md) e [`04-adding-mcp-app.md`](./04-adding-mcp-app.md).
Está dividido em três partes:

- **Parte 1** — padrões adotados no projeto (descritivo: o que existe hoje).
- **Parte 2** — gap-table comparando o projeto à skill oficial `mcp-builder`
  (Anthropic). Onde está alinhado, onde tem dívida, onde a divergência é
  deliberada.
- **Parte 3** — decisões arquiteturais explícitas com justificativa.

Dois públicos: o dev novo no time lê **Parte 1 + Parte 3** para internalizar
"como se faz aqui"; o arquiteto / revisor externo lê **Parte 2** para auditar.

---

## Parte 1 — Padrões adotados no projeto

### 1. Naming

Tool em `snake_case` (`calculate_ckd_epi`, `list_patient_consultations`). O
prefixo de namespace `<ns>__<tool>` é aplicado pelo aggregator do Root a partir
de `MCP_ENDPOINTS` — o MCP App não conhece o próprio prefixo. Workspace
package: `mcp-<dominio>` (`mcp-forms`, `mcp-consultations`).

### 2. Schema de input com Zod

Todo input de tool tem schema Zod, validado na borda antes da lógica de
domínio rodar. Exemplos: `apps/mcp-forms/src/mcp/tools/ckd-epi.ts:17`,
`apps/mcp-consultations/src/mcp/tools/list-patient-consultations.ts:6`. Tipos
inferidos do schema, não declarados duas vezes.

### 3. Audit logging NDJSON

Cada MCP App e o chat gravam um `apps/<app>/audit-logs/<ns>.ndjson` (ou
`chat.ndjson`). Kinds de entrada (ver `packages/mcp-runtime/src/audit/logger.ts:5`):
`tool_call`, `chat_turn`, `error`, `prefill_applied`, `prefill_sanitize_failed`.
Append-only, gitignored, fila interna serializa as escritas.

### 4. UI tool vs server tool

Critério único: presença de `_meta.ui.resourceUri` na tool. UI tool usa
`registerAppTool` + `registerAppResource` de
`@modelcontextprotocol/ext-apps/server` (ex.: `apps/mcp-forms/src/mcp/tools/ckd-epi.ts:25`).
Server tool usa `server.tool` cru — o chat renderiza só o texto/structured
content (ex.: `apps/mcp-consultations/src/mcp/tools/list-patient-consultations.ts:24`).

### 5. Transport Streamable HTTP stateless

Todo MCP App monta seu endpoint via `mountMcpRoute` de
`packages/mcp-runtime/src/transport.ts`, que usa `WebStandardStreamableHTTPServerTransport`
do SDK. Stateless por request: sem sessão, sem long-poll, sem keep-alive
sticky. Trocar transporte = trocar um arquivo.

### 6. CORS allowlist explícita

`createMcpApp({ corsOrigins })` recebe lista literal. POC só permite
`http://localhost:5174` (web) e `http://localhost:3000` (chat) — ver
`apps/mcp-forms/src/index.ts:12` e `apps/mcp-consultations/src/index.ts:21`.
Sem wildcard, sem reflect.

### 7. Aggregator lifecycle: fail-open

Start chama `Promise.allSettled` (ver `apps/chat/src/mcp/aggregator.ts:63`):
endpoint que falha não derruba o boot do chat — fica em status `degraded` e é
reconectado on-demand no próximo `callTool` que encontra o client ausente
(`aggregator.ts:68`).

### 8. Domain layer separada

Lógica pura em `src/domain/` (ex.: `apps/mcp-forms/src/domain/ckd-epi.ts`,
`apps/mcp-consultations/src/domain/consultations-repo.ts`). Sem `McpServer`,
sem Elysia, sem `audit`. Testes unit exercitam `domain/` direto, sem subir
servidor.

### 9. LLM via Databricks (não Anthropic direta)

SDK oficial `openai` com `baseURL` apontando para Databricks Model Serving —
ver `apps/chat/src/chat/orchestrator.ts:115` (`new OpenAI({ apiKey, baseURL })`).
Sem `@anthropic-ai/sdk` em `package.json` do chat. Política org, não escolha
técnica do projeto.

### 10. System prompt centralizado

Instruções de roteamento, tom e contrato de uso de tools ficam em
`apps/chat/src/chat/orchestrator.ts:8` (constante `SYSTEM_PROMPT`). **Nunca**
em descriptions de tool individual. Mudar comportamento global = editar um
arquivo no Root, sem tocar nos MCPs.

### 11. Tool descriptions em PT, ação-orientadas

Descrição é texto curto em PT-BR começando por verbo
("Calcula...", "Lista..."). É lida pelo LLM (que opera bilíngue) e pelo dev
que abre o catálogo. Sem markdown, sem listas — frases corridas.

### 12. Prefill sanitization

Args extraídos pelo LLM passam por um registry de sanitizers indexado por
tool prefixado — ver `apps/chat/src/chat/prefill-sanitizers.ts:19`
(`sanitizePrefill`). O sanitizer descarta silenciosamente campos inválidos
(valores fora de enum, tipos errados) e devolve um objeto seguro para o form
renderizar pré-preenchido. Falha no sanitizer vira audit `prefill_sanitize_failed`.

---

## Parte 2 — Gap-table: projeto × `mcp-builder` (Anthropic)

### Por que esta tabela existe

Este projeto é uma **POC**: nem tudo precisa estar no estado-da-arte, mas o
time precisa **saber o que ainda não está**. A gap-table compara, dimensão por
dimensão, as recomendações da skill oficial `mcp-builder` (Anthropic) contra o
que o projeto adota hoje. Ela serve a três objetivos:

1. **Transparência** — qualquer dev novo (ou auditor externo) vê em uma página
   o que é decisão consciente, o que é dívida, e o que está alinhado. Sem essa
   tabela, "está OK assim?" vira discussão recorrente.
2. **Roteiro de evolução** — itens marcados como *Gap* viram candidatos
   naturais a issues/tasks. Não é todo *Gap* que precisa virar trabalho
   imediato, mas ele fica visível em vez de tácito.
3. **Justificar omissões** — alguns gaps são deliberados ("POC local, não
   precisa de auth"). Documentar isso evita que alguém "corrija" no futuro sem
   entender o contexto, e também evita que o time esqueça de revisitar quando
   o contexto mudar (ex.: ao colocar em produção).

### Como ler

- **Alinhado** — projeto faz o que `mcp-builder` recomenda. Manter o padrão.
- **Gap** — falta adotar; deve virar trabalho em algum momento.
- **Gap consciente** — decisão explícita de não adotar agora; coluna registra
  a condição que dispararia a revisão.
- **Equivalente** — projeto resolve o problema de forma diferente, mas com o
  mesmo efeito. Não é gap.
- **N/A** — recomendação não aplica ao contexto do projeto.

### Quando atualizar

Reler e ajustar esta tabela sempre que: (a) novo MCP App for adicionado, (b)
decisão arquitetural mudar, (c) o projeto sair da fase POC, ou (d) a skill
`mcp-builder` for atualizada.

### Tabela

| Dimensão | mcp-builder recomenda | Projeto hoje | Gap / decisão |
|---|---|---|---|
| Tool naming | prefixo de serviço (`github_create_issue`) | namespace externo (`forms__calculate_ckd_epi`) | Equivalente — `<ns>__` cumpre o papel do prefixo, gerado pelo aggregator |
| Tool annotations | `readOnlyHint`, `destructiveHint`, `idempotentHint`, `openWorldHint` | Não usados | **Gap** — adicionar nas próximas tools; baixo custo |
| Response format | suporte `json` + `markdown` via param | Só `structuredContent` JSON | **Gap consciente** — POC não precisa de markdown; revisitar se houver consumo humano direto |
| Pagination | `limit`, `has_more`, `next_offset`/`cursor` em listagens | `consultations__list_*` aceita `limit` mas não retorna `has_more`/cursor | **Gap** — completar quando dataset crescer; tutorial 04 já mostra o padrão correto |
| Transport | Streamable HTTP stateless para remoto | Stateless HTTP via `mcp-runtime` | Alinhado |
| Input validation | Zod/Pydantic na borda | Zod em todas as tools | Alinhado |
| Auth | OAuth 2.1 ou API key em ENV | POC sem auth (local-only) | **Gap consciente** — adicionar antes de qualquer deploy externo |
| DNS rebinding | validar `Origin`, bind 127.0.0.1 | CORS allowlist apenas | **Gap parcial** — aceitável local; revisitar |
| Error handling | erros dentro do `result` + msg acionável | Aggregator captura, `tool_timeout`, audit `error` | Alinhado |
| Logging em stdio | nunca stdout em stdio | N/A (usamos HTTP) | Não aplicável |
| Testing | functional + integration + security + perf | unit + integration + e2e Playwright | Alinhado para POC; security/perf não cobertos |
| Docs | exemplos práticos + permissões | Spec + plans + este conjunto | Esta documentação fecha o gap |

> Correções aplicadas à versão original: a linha de **Pagination** foi
> ajustada porque `list_patient_consultations` já aceita `limit`
> (`apps/mcp-consultations/src/mcp/tools/list-patient-consultations.ts:16`), só
> não retorna `has_more`/cursor — o gap real é menor do que "lista inteira".

---

## Parte 3 — Decisões arquiteturais explícitas

### D1. Multi-MCP por domínio (não monolito)

Cada domínio funcional vira um MCP App independente, com porta, audit e
deploy próprios. Ganhos: isolamento (falha em consultations não afeta forms,
graças ao fail-open do aggregator), ownership por equipe, evolução
independente. A POC tem 2 MCPs (forms, consultations); o tutorial em
[`04-adding-mcp-app.md`](./04-adding-mcp-app.md) mostra como adicionar um
terceiro sem tocar nos existentes.

### D2. LLM mora no `chat`, não em cada MCP

MCP é provedor puro de capacidades: tools + resources. Orquestração, system
prompt e a escolha do modelo ficam num único lugar (o Root,
`apps/chat`). Cada autor de MCP escreve sua tool em isolamento, sem precisar
saber qual modelo está rodando nem que prompt engineering existe no
chat. Trocar de modelo, ajustar tom global ou mudar a estratégia de routing =
editar `orchestrator.ts`, sem PR em N MCPs.

### D3. Aggregator próprio (não multi-server do MCP SDK)

O SDK oferece um cliente que pode falar com múltiplos servers, mas não cobre
três requisitos do projeto: (a) namespacing externo com `<ns>__<tool>`, (b)
audit fail-open por endpoint com `tool_timeout` (`orchestrator.ts:236`) e
status `degraded` por client, (c) distinção UI tool vs server tool via
`_meta.ui.resourceUri`. Reescrever esses três no topo do multi-server custaria
mais do que manter `apps/chat/src/mcp/aggregator.ts` (~170 linhas, testado).

### D4. Databricks via SDK `openai`

A camada padrão de IA da afya parceiro hub é Databricks Model Serving, que
expõe Claude (e outros) via API OpenAI-compatível. O chat usa o SDK oficial
`openai` apontando `baseURL` para o Databricks
(`apps/chat/src/chat/orchestrator.ts:115`). Sem perda de capacidade vs.
Anthropic direta para o que o projeto usa hoje (tool calling, JSON mode).
Ver memória do projeto: `project_llm_via_databricks.md`.

### D5. `mcp-runtime` como package (não duplicar boot)

Lifecycle comum — Elysia + CORS + `mountMcpRoute` + audit logger — vive em
`@mcp-forms/mcp-runtime`. Cada MCP App fica curto (`mcp-forms/src/index.ts`
tem 24 linhas, `mcp-consultations/src/index.ts` tem 31). Mudar transporte ou
política de CORS = editar um arquivo. Trade-off aceito: acoplamento de versão
entre MCPs (todos no mesmo monorepo, todos sobem juntos); se algum dia um MCP
precisar sair, faz fork da runtime na hora.
