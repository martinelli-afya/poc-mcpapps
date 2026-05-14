# 01 — Visão geral

Este documento é a primeira leitura de quem chega no projeto. Define o problema,
o vocabulário e a stack. Não entra em detalhe de implementação — para isso, veja
os documentos seguintes (`02-mcp-router.md`, `03-mcp-app.md`).

## Sobre o MCP

[Model Context Protocol (MCP)](https://modelcontextprotocol.io) é um protocolo
aberto que padroniza como um LLM descobre e invoca capacidades externas (tools,
resources, prompts) expostas por servidores independentes. Em vez de embutir
chamadas a APIs externas dentro do prompt ou do código do agente, o servidor
MCP expõe um catálogo declarativo de tools, e o cliente (host LLM) decide quando
chamá-las com base em schemas e descrições.

Neste projeto, um **MCP App** é um serviço HTTP autônomo que implementa esse
protocolo via `@modelcontextprotocol/sdk` e oferece um conjunto coeso de tools
de um domínio (formulários clínicos, consultas, etc.). Cada MCP App é executado
como um processo separado, com seu próprio ciclo de vida, configuração e
auditoria.

## Conceito do projeto

O `mcp-forms` segue um padrão **MCP Root + MCP Apps**:

- O **MCP Root** (`apps/chat`) é o orquestrador: recebe o chat do usuário,
  conversa com o LLM (Databricks via SDK OpenAI-compatível) e agrega tools de
  múltiplos MCP Apps através do `McpAggregator`
  (`apps/chat/src/mcp/aggregator.ts:44`).
- Os **MCP Apps** (`apps/mcp-forms`, `apps/mcp-consultations`) são serviços de
  domínio: cada um expõe suas tools por HTTP e é descoberto dinamicamente pelo
  Root via a variável `MCP_ENDPOINTS`.

Essa separação traz três ganhos principais:

1. **Isolamento** — falha em um MCP App não derruba o chat nem os demais; o
   aggregator é fail-open (loga o erro e continua sem as tools daquele app).
2. **Ownership por equipe** — cada domínio (forms, consultas, …) tem seu próprio
   app, `.env`, testes, logs de auditoria e ciclo de release.
3. **Evolução independente** — adicionar um novo MCP App não exige alterar o
   Root além de uma variável de ambiente (ver `04-adding-mcp-app.md`).

O preço dessa separação é uma rede em volta: cada chamada de tool atravessa
HTTP. Para o caso de uso (chat clínico interativo), a latência adicional é
aceitável e o ganho em modularidade compensa.

## Diagrama D1 — Fluxo end-to-end

```mermaid
flowchart LR
  U[Usuário] --> W[apps/web]
  W -->|POST /chat| C[apps/chat<br/>MCP Root]
  C <-->|OpenAI-compat| L[Databricks<br/>Model Serving]
  C <-->|MCP/HTTP| F[apps/mcp-forms]
  C <-->|MCP/HTTP| K[apps/mcp-consultations]
  F -.->|UI resource HTML| W
```

Em uma requisição típica:

1. O usuário envia uma mensagem via `apps/web`.
2. `apps/chat` consulta o LLM com a lista agregada de tools dos MCP Apps
   registrados.
3. O LLM decide chamar uma tool (ex.: `forms__calculate_ckd_epi`); o Root
   resolve o namespace e invoca o MCP App correspondente.
4. Se a tool é uma **UI tool**, ela retorna um recurso HTML que o frontend
   renderiza inline via `@mcp-ui/client`; ao submeter, o form chama de volta
   uma server tool para concluir a operação.
5. Se a tool é uma **server tool**, ela executa no MCP App e devolve
   `structuredContent` ao LLM, que sintetiza a resposta final.

## Glossário

- **namespace** — prefixo `<ns>__` que o aggregator atribui a cada tool para
  evitar colisão entre MCPs (ex.: `forms__calculate_ckd_epi`).
- **UI tool** — tool MCP que tem `_meta.ui.resourceUri`; renderiza um form HTML
  no chat antes de devolver resultado.
- **server tool** — tool MCP comum: executa no servidor e devolve
  `structuredContent` ao LLM.
- **prefill** — valores extraídos do prompt pelo LLM, saneados, e usados para
  abrir o form parcialmente preenchido.
- **audit** — log NDJSON por app em `audit-logs/<ns>.ndjson`, onde `<ns>` é o
  namespace curto do app (ex.: `forms.ndjson`, `consultations.ndjson`);
  caminho configurável via `AUDIT_LOG_PATH`. Cada tool call grava uma entry.
- **MCP endpoint** — URL HTTP de um MCP App; registrada em `apps/chat/.env`
  (`MCP_ENDPOINTS=ns=url,…`).
- **MCP Root / MCP App** — Root é o orquestrador (`apps/chat`); App é cada
  serviço de domínio descoberto pelo Root.

## Stack

- **Runtime:** Bun + Elysia + `@modelcontextprotocol/sdk` (TypeScript).
- **LLM:** Databricks Model Serving consumido via SDK `openai` com `baseURL`
  apontando para o workspace Databricks. **Não** usa `@anthropic-ai/sdk` —
  todos os modelos (incluindo Claude) são acessados pelo gateway Databricks.
- **MCP transport:** Streamable HTTP (stateless JSON) montado via
  `packages/mcp-runtime` — ver `createMcpApp` em
  `packages/mcp-runtime/src/index.ts:11`.
- **Frontend:** Vite + React + `@mcp-ui/client` em `apps/web`.
- **Forms ricos:** React em `packages/forms/<form-name>/`, bundlado para HTML
  estático servido como UI resource em `apps/mcp-<dominio>/resources/`.
- **Testes:** `bun test` por workspace; o root expõe `bun --filter '*' test`
  como atalho.
- **Auditoria:** helper `createAuditLogger` em `packages/mcp-runtime` grava
  NDJSON por app (uma linha por tool call).

## Convenções de monorepo

- **Workspaces Bun** declarados em `package.json:6-10` (`packages/*`,
  `packages/forms/*`, `apps/*`).
- **`apps/`** contém serviços executáveis; cada um com `src/` e `tests/` (os
  backends MCP e o `apps/chat` também têm `.env.example`; `apps/web` não usa
  `.env`). O diretório `audit-logs/` é criado em runtime na pasta de cada app
  (`apps/<app>/audit-logs/<ns>.ndjson` por padrão, onde `<ns>` é o namespace
  curto definido em `config.auditLogPath` — ex.:
  `apps/mcp-forms/audit-logs/forms.ndjson`,
  `apps/mcp-consultations/audit-logs/consultations.ndjson`. Override via
  `AUDIT_LOG_PATH`).
- **`packages/`** contém bibliotecas compartilhadas, consumidas via workspace
  deps (ex.: `@mcp-forms/mcp-runtime`, `@mcp-forms/shared`).
- **Portas dedicadas por app** (ver `apps/<name>/src/config.ts`):
  - `apps/chat` → `:3000`
  - `apps/mcp-forms` → `:3001`
  - `apps/mcp-consultations` → `:3002`
  - `apps/web` (Vite dev server) → `:5174`
- **Configuração:** `.env` por app, com `.env.example` versionado; nenhum
  segredo no repositório.

## Por onde seguir

- Para entender como o Root descobre, agrega e invoca as tools, siga para
  [`02-mcp-router.md`](./02-mcp-router.md).
- Para o ciclo de vida interno de um MCP App (handlers, schemas, recursos UI),
  veja [`03-mcp-app.md`](./03-mcp-app.md).
- Para o passo a passo de criar um novo MCP App,
  [`04-adding-mcp-app.md`](./04-adding-mcp-app.md).
- Para boas práticas de tools, prompts e UI,
  [`05-best-practices.md`](./05-best-practices.md).
