# afya-assist-agent

MCP server em Python (Deep Agents/LangGraph) servindo uma tool `ask_agent` que
encaminha a pergunta a um Deep Agent rodando sobre o Databricks Model Serving.

> **Importante:** este app **não** faz parte do workspace Bun do monorepo e
> **não** sobe com `bun run dev` no root. Roda como um processo Python
> independente em `http://127.0.0.1:4003/mcp` por default.

## Setup

Pré-requisito: `uv` instalado (`brew install uv` no macOS).

```bash
cd apps/afya-assist-agent
uv sync                # cria .venv/ e instala deps a partir do uv.lock
cp .env.example .env   # preencha DATABRICKS_BASE_URL / TOKEN / MODEL
```

## Variáveis de ambiente

| Var | Obrigatória | Default | O que é |
|---|---|---|---|
| `DATABRICKS_BASE_URL` | sim | — | URL `serving-endpoints` do workspace Databricks |
| `DATABRICKS_TOKEN` | sim | — | PAT (`dapi-...`) |
| `DATABRICKS_MODEL` | sim | — | Nome do serving endpoint a usar |
| `MCP_AGENT_HOST` | não | `127.0.0.1` | Interface de bind |
| `MCP_AGENT_PORT` | não | `4003` | Porta |
| `LOG_LEVEL` | não | `INFO` | Nível de log Python |

## Rodar

```bash
uv run afya-assist-agent
# ou equivalente:
uv run python -m afya_assist_agent
```

Saída esperada:
```
INFO:afya_assist_agent.server:afya-assist-agent model=databricks-claude-sonnet-4 listening on 127.0.0.1:4003/mcp
```

## Testes

```bash
uv run pytest -v
uv run ruff check src tests
```

## Smoke test manual (via MCP Inspector)

Em outro terminal, com o servidor rodando:

```bash
npx @modelcontextprotocol/inspector http://127.0.0.1:4003/mcp
```

No Inspector:

1. **Tools → List** → deve aparecer `ask_agent`.
2. **Tools → Call `ask_agent`** com `{ "query": "olá" }`.
3. Se as credenciais Databricks forem válidas → texto real do modelo.
4. Se forem inválidas → string começando com `[error] ...` (servidor **não** cai).
