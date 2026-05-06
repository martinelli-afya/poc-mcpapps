# mcp-forms

POC: MCP Apps para formulários clínicos interativos. Caso de validação: **CKD-EPI 2021**.

## Visão geral

```
apps/web      ← chat UI (Vite + React + @mcp-ui/client)
apps/server   ← MCP server + chat orchestrator (Bun + ElysiaJS, LLM via Databricks)
packages/
  forms/      ← React forms (1 calculadora por pacote)
  shared/     ← tipos + validação compartilhados
```

Fluxo end-to-end: usuário pede em linguagem natural → backend invoca tool MCP → form renderiza no chat → usuário preenche → cálculo determinístico no servidor → resultado volta para o chat e para o contexto do LLM.

## Quickstart

```bash
bun install
cp apps/server/.env.example apps/server/.env  # editar DATABRICKS_TOKEN/BASE_URL/MODEL
bun run build:forms
bun run dev:server &
bun --cwd apps/web run dev
```

Abrir http://localhost:5174.

## Comandos

| Comando | O quê |
|---|---|
| `bun run dev:server` | sobe Elysia em :3000 |
| `bun run dev:form:ckd-epi` | sobe Vite + mock-host (sem backend) |
| `bun --cwd apps/web run dev` | sobe web app em :5174 |
| `bun run build:forms` | bundla forms → `apps/server/resources/` |
| `bun --filter '*' test` | unit + integration |
| `bun --cwd apps/web run test:e2e` | roundtrip Playwright (precisa backend; usa MOCK_LLM=1) |

## Documentação

- Spec: `docs/superpowers/spec/2026-05-05_mcp_form.md`
- Planos: `docs/superpowers/plans/`
- Guia "nova calculadora": `docs/adicionar-nova-calculadora.md`
- Resultados da POC: `docs/superpowers/notes/2026-05-05-resultado-criterios.md`
