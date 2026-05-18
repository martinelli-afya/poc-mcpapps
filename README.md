# mcp-forms

POC: MCP Apps para formulários clínicos interativos. Caso de validação: **CKD-EPI 2021**.

## Visão geral

```
apps/chat              ← MCP Root: orquestra LLM (Databricks via OpenAI SDK) e
                         agrega múltiplos MCP Apps via aggregator
apps/mcp-forms         ← MCP App de formulários ricos (UI tools); ex.: CKD-EPI
apps/mcp-consultations ← MCP App server-only para dados de consulta
apps/web               ← Chat UI (Vite + React + @mcp-ui/client)
apps/afya-assist-agent ← MCP App em Python (Deep Agents/LangGraph); roda fora
                         do workspace Bun, ver apps/afya-assist-agent/README.md
packages/
  mcp-runtime/         ← lifecycle compartilhado (createMcpApp, audit, transport)
  forms/               ← React forms (1 calculadora por pacote)
  shared/              ← tipos + validação compartilhados
```

O app `apps/afya-assist-agent` é gerenciado com `uv` (Python) e **não** entra no `bun run dev` do root; veja [`apps/afya-assist-agent/README.md`](./apps/afya-assist-agent/README.md) para subir.

Fluxo end-to-end: usuário digita prompt → web → chat → LLM decide tool →
aggregator roteia ao MCP correto → resultado volta ao web e ao LLM. Para
tools de UI (forms), o resultado passa por renderização HTML no chat antes
de voltar ao LLM. **Arquitetura detalhada em [`docs/architecture/`](./docs/architecture/README.md).**

## Quickstart

```bash
bun install
cp apps/chat/.env.example apps/chat/.env  # editar DATABRICKS_TOKEN/BASE_URL/MODEL
bun run dev                                # sobe os 4 apps em paralelo
```

Abrir http://localhost:5174.

## Comandos

| Comando | O quê |
|---|---|
| `bun run dev` | sobe os 4 apps (mcp-forms, mcp-consultations, chat, web) via concurrently |
| `bun run dev:form:ckd-epi` | sobe Vite + mock-host (sem backend) |
| `bun run build:forms` | bundla forms → `apps/mcp-forms/resources/` |
| `bun --filter '*' test` | unit + integration |
| `bun --filter '*' typecheck` | TS strict em todos os pacotes |
| `bun --cwd apps/web run test:e2e` | roundtrip Playwright (precisa backend rodando; usa `MOCK_LLM=1`) |

## Documentação

- **Arquitetura (referência viva): [`docs/architecture/`](./docs/architecture/README.md)** — comece por aqui
- Specs: `docs/superpowers/spec/`
- Planos: `docs/superpowers/plans/`
- Notas/resultados: `docs/superpowers/notes/`
