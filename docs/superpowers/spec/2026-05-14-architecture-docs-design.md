# Spec: Documentação de arquitetura do projeto MCP

**Data:** 2026-05-14
**Status:** Design aprovado, aguardando plano de implementação
**Skill aplicada:** `superpowers:brainstorming` + `anthropics/skills@mcp-builder` (referência)

## Objetivo

Produzir um conjunto de documentos de arquitetura **vivos** (referência consultável, não histórico) que cubram:

1. O que é o projeto (visão geral)
2. Como funciona o **MCP Router** (`apps/chat`)
3. Como é a anatomia de um **MCP App** (`apps/mcp-forms`, `apps/mcp-consultations`)
4. Como **adicionar um novo MCP App** ao router
5. **Boas práticas** adotadas + gaps explícitos vs. recomendação oficial da Anthropic (`mcp-builder`)

Público-alvo: ambos — devs novos no onboarding interno **e** arquitetos/tech-leads avaliando o padrão.

## Escopo

### Em escopo

- Criação de `docs/architecture/` com 6 arquivos markdown.
- Substituição (deleção) de `docs/adicionar-nova-calculadora.md` — conteúdo útil migra para `04-adding-mcp-app.md`.
- Atualização do `README.md` da raiz para apontar para `docs/architecture/README.md`.
- 6 diagramas mermaid (renderizados nativamente no GitHub).
- Tabela "gap vs. `mcp-builder`" com decisões arquiteturais explícitas.

### Fora de escopo

- Reescrever specs/plans antigos em `docs/superpowers/`.
- Testes automatizados de documentação (link checker, snippet runners) — custo alto p/ POC.
- Versionamento dos docs por release.
- Geração automática (TypeDoc etc.) — doc é narrativa, não API reference.
- Tradução para EN — projeto e time são PT-BR (mantém consistência com README, commits, specs existentes).
- Mudanças de código no projeto (refatorações motivadas por gaps com `mcp-builder` ficam como TODOs/issues registradas no `05-best-practices.md`).

## Estrutura de arquivos

```
docs/architecture/
  README.md              ← índice + navegação (~30 linhas)
  01-overview.md         ← visão geral + diagrama end-to-end (~150 linhas)
  02-mcp-router.md       ← apps/chat como router (~250 linhas)
  03-mcp-app.md          ← anatomia de um MCP App (~200 linhas)
  04-adding-mcp-app.md   ← tutorial passo-a-passo (~250 linhas)
  05-best-practices.md   ← padrões + gap-table + decisões (~200 linhas)
```

Tamanhos são alvos aproximados — usados para detectar drift (arquivos crescendo demais sinalizam que perderam foco).

## Conteúdo por documento

### `README.md` (índice)

- 1 parágrafo de pitch da arquitetura.
- Tabela: arquivo → quando ler.
- Links cruzados.

### `01-overview.md`

- O que é MCP (1 parágrafo) + o que é MCP Apps.
- Conceito do projeto: **MCP Root (router)** + **MCP Apps por domínio**.
- **Diagrama D1** (mermaid `flowchart`): user → web → chat → aggregator → {mcp-forms, mcp-consultations} → LLM (Databricks).
- Glossário curto: *namespace*, *UI tool*, *server tool*, *prefill*, *audit*.
- Stack: Bun + Elysia + MCP SDK TS, Databricks Model Serving via OpenAI SDK.
- Convenções de monorepo (workspaces, packages).

### `02-mcp-router.md`

- Papel do `apps/chat`: descobrir tools, expor catálogo ao LLM, rotear `tool_calls` ao MCP correto, devolver resultado/UI ao web.
- Componentes:
  - `McpAggregator` (`apps/chat/src/mcp/aggregator.ts`) — start, reconnect, status, callTool com fail-open.
  - `McpEndpointConfig` (`apps/chat/src/mcp/endpoints-config.ts`) — formato `MCP_ENDPOINTS=ns=url,…` (ENV é fonte da verdade).
  - Namespacing `<ns>__<tool>` — motivação (evitar colisão entre MCPs).
  - `buildOpenAiToolsCatalog` — conversão do catálogo para formato OpenAI/Databricks.
  - `createChatHandler` — loop de tool-calls, distinção **UI tool** (com `_meta.ui.resourceUri`) vs **server tool**, timeout 10s, audit, prefill sanitization.
- **Diagrama D2** (mermaid `flowchart`): aggregator lifecycle (parseEnv → start → listTools → ramo degraded → reconnect).
- **Diagrama D3** (mermaid `sequenceDiagram`): loop completo de tool-calls com ramos UI tool / server tool.
- Degradação: o que acontece se um MCP cai (status `degraded`, retry no `callTool`).

### `03-mcp-app.md`

- Anatomia de um MCP App (estrutura comum de `apps/mcp-forms` e `apps/mcp-consultations`):

  ```
  src/
    config.ts       ← env + porta
    domain/         ← lógica pura, testável
    mcp/
      server.ts     ← buildMcpServer (composição)
      tools/        ← register*Tool por tool
      resources/    ← register*Resource (UI tools)
    index.ts        ← createMcpApp + listen
  ```

- `packages/mcp-runtime`: o que `createMcpApp` faz (transporte streamable HTTP, CORS, audit logger, lifecycle).
- **Dois tipos de tool**:
  - **Server tool** (`consultations__list_patient_consultations`): executa server-side, devolve `structuredContent` ao LLM.
  - **UI tool** (`forms__calculate_ckd_epi`): registra resource HTML em `ui://forms/<id>/v1` + `_meta.ui.resourceUri` na tool → web app renderiza o form, usuário submete, `calculate` roda server-side.
- Zod schema + audit logging em cada handler.
- Auditoria: por que existe, formato, onde grava (`audit-logs/`).
- **Diagrama D4** (mermaid `flowchart`): `index.ts` → `createMcpApp` → registerResources + registerTools → Elysia listen.
- **Diagrama D5** (mermaid `sequenceDiagram`): UI tool flow detalhado — `_meta.ui.resourceUri` → `ToolUiBlock` → `readResource` → bundle React → form → `callServerTool` → roundtrip.

### `04-adding-mcp-app.md` (tutorial)

Exemplo canônico: `mcp-prescriptions` (fictício, plausível no domínio clínico). Lista prescrições ativas de um paciente. **Server tool** (`prescriptions__list_active`), sem UI, exercita paginação.

- Inputs: `{ patient_id: string, include_expired?: boolean, limit?: number }`.
- Outputs: `{ items: Prescription[], count, has_more }`.
- Annotations: ao menos `readOnlyHint: true` (demais conforme `mcp-builder`; `openWorldHint` permanece no default `true` porque a tool consulta estado externo).

**Passos do tutorial:**

1. Scaffold do app (cópia da estrutura de `apps/mcp-consultations`).
2. `package.json` + `tsconfig.json` + `config.ts`.
3. Domain layer (lógica pura + testes).
4. Tool com Zod + audit + annotations.
5. `index.ts` com `createMcpApp`.
6. Registrar no `apps/chat/.env` → `MCP_ENDPOINTS=…,prescriptions=http://localhost:3003/mcp`.
7. Adicionar ao `concurrently` no `package.json` raiz.
8. Smoke test: `curl /mcp/health`, mandar prompt no chat, ver tool aparecer.
9. Checklist final (testes, audit, naming, descriptions claras para o LLM).

**Seção "Variante: MCP App com UI tool"** ao fim do mesmo doc, mostrando os deltas para registrar um resource HTML + `_meta.ui.resourceUri` (incorpora o útil do `adicionar-nova-calculadora.md`).

- **Diagrama D6** (mermaid `flowchart`): os 9 passos como nós sequenciais.
- Fechamento: *"Se algum passo deste tutorial não bateu com a realidade, abra PR atualizando este doc."* (anti-staleness cultural.)

### `05-best-practices.md`

**Parte 1 — Padrões adotados no projeto** (descritivos)

- Naming: tool `snake_case`, namespace `<ns>__<tool>` no aggregator, app `mcp-<dominio>`.
- Schema: Zod em todo input de tool (validação na borda).
- Audit logging: toda chamada de tool grava entry em `audit-logs/`; kinds (`tool_call`, `chat_turn`, `prefill_applied`, etc.) — referência a `packages/mcp-runtime`.
- UI vs Server tool: critério de escolha + onde fica o `_meta.ui.resourceUri`.
- Transport: Streamable HTTP (stateless JSON) por ser multi-cliente e remoto.
- CORS: allowlist explícita no `createMcpApp`.
- Lifecycle do aggregator: fail-open no start, reconnect on `callTool` failure, status `degraded` exposto.
- Domain layer: lógica pura em `src/domain/` separada da camada MCP — testes unit independem do transporte.
- LLM via Databricks (não Anthropic direta): SDK `openai` com `baseURL` do Databricks, `tool_calls` formato OpenAI.
- System prompt: instruções de roteamento ficam no chat (`orchestrator.ts:8`), não nas tool descriptions.
- Tool descriptions: ação-orientadas, em PT (idioma do usuário e do system prompt).
- Prefill sanitization: extração de valores do prompt → sanitizer registry → audit → form abre pré-preenchido.

**Parte 2 — Gap-table: projeto × `mcp-builder` (Anthropic)**

Preâmbulo:

- **Por que existe**: transparência (todos veem o que é decisão consciente vs. dívida), roteiro de evolução (gaps viram candidatos a issues), justificar omissões (evita "correções" futuras sem contexto).
- **Como ler**: *Alinhado*, *Gap*, *Gap consciente*, *Equivalente*, *N/A*.
- **Quando atualizar**: (a) novo MCP App, (b) mudança arquitetural, (c) saída da fase POC, (d) atualização da skill `mcp-builder`.

Tabela:

| Dimensão | mcp-builder recomenda | Projeto hoje | Gap / decisão |
|---|---|---|---|
| Tool naming | prefixo de serviço (`github_create_issue`) | namespace externo (`forms__calculate_ckd_epi`) | Equivalente — `<ns>__` cumpre o papel do prefixo, gerado pelo aggregator |
| Tool annotations | `readOnlyHint`, `destructiveHint`, `idempotentHint`, `openWorldHint` | Não usados | **Gap** — adicionar nas próximas tools; baixo custo |
| Response format | suporte `json` + `markdown` via param | Só `structuredContent` JSON | **Gap consciente** — POC não precisa de markdown; revisitar se houver consumo humano direto |
| Pagination | `limit`, `has_more`, `next_offset`/`cursor` em listagens | `consultations__list_*` retorna lista inteira | **Gap** — implementar quando dataset crescer; documentar como TODO no tutorial |
| Transport | Streamable HTTP stateless para remoto | ✅ stateless HTTP via `mcp-runtime` | Alinhado |
| Input validation | Zod/Pydantic na borda | ✅ Zod em todas as tools | Alinhado |
| Auth | OAuth 2.1 ou API key em ENV | ❌ POC sem auth (local-only) | **Gap consciente** — adicionar antes de qualquer deploy externo |
| DNS rebinding | validar `Origin`, bind 127.0.0.1 | CORS allowlist apenas | **Gap parcial** — aceitável local; revisitar |
| Error handling | erros dentro do `result` + msg acionável | ✅ Aggregator captura, `tool_timeout`, audit | Alinhado |
| Logging em stdio | nunca stdout em stdio | N/A (usamos HTTP) | Não aplicável |
| Testing | functional + integration + security + perf | unit + integration + e2e Playwright | Alinhado para POC; security/perf não cobertos |
| Docs | exemplos práticos + permissões | Spec + plans + este conjunto | Esta documentação fecha o gap |

**Parte 3 — Decisões arquiteturais explícitas** (~10 linhas cada)

- Por que multi-MCP por domínio (e não 1 servidor monolítico): isolamento de deploy, fail-open por domínio, ownership por equipe.
- Por que o LLM no `chat`, não em cada MCP: MCP é provedor puro de capacidades; orquestração e prompt engineering num único lugar (o router).
- Por que aggregator no `chat` (e não multi-server do MCP SDK): controle total sobre namespacing, audit, retry/degraded, prefill, timeouts.
- Por que Databricks via OpenAI SDK: política org; sem perda de capacidade vs. Anthropic direta.
- Por que `mcp-runtime` como package: cada MCP App fica curto; lifecycle (CORS, audit, transport) num só lugar.

## Estratégia de validação (anti-staleness)

Três salvaguardas leves contra o destino do `adicionar-nova-calculadora.md`:

1. **Citações `file:path:line`** em todo conceito-chave — se o arquivo some/renomeia, a citação quebra na revisão e força atualização.
2. **Snippets curtos (≤ 15 linhas)** que ilustram shape, não substituem o código. O bloco aponta para o arquivo de origem como fonte da verdade.
3. **Self-check no tutorial** — última linha do `04-adding-mcp-app.md`: contrato cultural de que quem adiciona MCP atualiza o doc.

## Diagramas (mermaid)

| ID | Doc | Tipo | Mostra |
|---|---|---|---|
| D1 | 01-overview | flowchart | End-to-end: user → web → chat → MCPs + LLM |
| D2 | 02-mcp-router | flowchart | Aggregator lifecycle (parseEnv → start → degraded → reconnect) |
| D3 | 02-mcp-router | sequenceDiagram | Loop de tool-calls com ramos UI / server |
| D4 | 03-mcp-app | flowchart | Anatomia: index → createMcpApp → register* → listen |
| D5 | 03-mcp-app | sequenceDiagram | UI tool flow detalhado (form roundtrip) |
| D6 | 04-adding-mcp-app | flowchart | 9 passos do tutorial sequenciais |

## Critérios de sucesso

- Um dev novo no projeto consegue, lendo só estes 6 arquivos, montar mentalmente como o sistema funciona end-to-end.
- Adicionar um novo MCP App seguindo `04-adding-mcp-app.md` leva ≤ 30 min para alguém que já fez setup do repo.
- A gap-table torna explícito (sem ambiguidade) o que é estado-da-arte, o que é decisão consciente e o que é dívida.
- `docs/adicionar-nova-calculadora.md` não existe mais; nada no repo aponta para ele.
- `README.md` da raiz tem link visível para `docs/architecture/README.md`.

## Riscos e mitigações

| Risco | Mitigação |
|---|---|
| Doc envelhece como aconteceu com o legado | Citações `file:path:line` + snippets curtos + self-check no tutorial |
| Doc fica longo demais e ninguém lê | Tamanhos-alvo por arquivo; índice/README como entrada; ToC clara em cada doc |
| Exemplo fictício (`mcp-prescriptions`) confunde leitor que tenta criar e não encontra | Marcar explicitamente como "exemplo fictício, não está no repo" em cada bloco do tutorial |
| Gap-table vira lista de "TODOs eternos" | Coluna "decisão" deixa explícito o que dispara revisão (não é todo gap que precisa virar issue) |

## Dependências

- Nenhuma. Doc puro, sem mudança de código.
- Skill `anthropics/skills@mcp-builder` já instalada localmente; usada como referência (não dependência de runtime).

## Próximo passo

Após aprovação deste spec, invocar `superpowers:writing-plans` para gerar plano de implementação detalhado, com tasks por arquivo e ordem de execução.
