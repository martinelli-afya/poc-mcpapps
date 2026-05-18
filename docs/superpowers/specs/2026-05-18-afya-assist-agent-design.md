# Afya Assist Agent — MCP server em Python com Deep Agents

**Status:** aprovado (brainstorming)
**Data:** 2026-05-18
**Escopo:** primeira versão "básica" — esqueleto pronto + Deep Agent mínimo funcionando, standalone (sem integração ao `apps/chat`).

## 1. Contexto

O monorepo `mcp-forms` hoje tem dois MCP Apps em TypeScript (`apps/mcp-forms`,
`apps/mcp-consultations`) servidos via Bun/Elysia + `@modelcontextprotocol/sdk`,
agregados pelo orquestrador `apps/chat` através da env `MCP_ENDPOINTS`. Toda
chamada LLM passa pelo Databricks Model Serving (OpenAI-compatível) — regra
de projeto.

Queremos um terceiro MCP App em **Python**, construído sobre
[Deep Agents](https://docs.langchain.com/oss/python/deepagents/overview)
(LangGraph-based), com a intenção futura de evoluir para um assistente
clínico mais rico. Nesta primeira entrega o objetivo é puramente
**estabelecer a base**: tooling, layout, integração com Databricks via
`ChatOpenAI`, e uma tool MCP única que invoca o agent.

## 2. Decisões já tomadas

| Eixo | Decisão | Justificativa |
|---|---|---|
| Escopo | Esqueleto MCP + Deep Agent mínimo funcionando | Permite roundtrip ponta-a-ponta sem trabalho desnecessário; sub-agents/tools custom ficam para depois. |
| Integração com `apps/chat` | Standalone (não registrar em `MCP_ENDPOINTS`) | YAGNI agora; o transport HTTP é o mesmo padrão, integração depois é uma linha de env. |
| LLM | Databricks Model Serving via `ChatOpenAI(base_url=...)` | Consistência com o restante do projeto. |
| Tooling Python | `uv` | Recomendado pela doc do LangChain/Deep Agents; rápido; `pyproject.toml` + `uv.lock`. |
| Transport MCP | Streamable HTTP, stateless, JSON | Mesmo padrão dos MCPs TS do projeto; SDK Python `mcp` suporta nativamente. |
| Workspace Bun | Fora dele | É Python; não deve aparecer em `package.json`/`workspaces` nem no `concurrently` do root. |

## 3. Arquitetura

```
apps/afya-assist-agent/              ← processo Python independente
├── pyproject.toml                   ← uv + ruff + pytest
├── uv.lock                          ← commitado
├── .env.example
├── .python-version                  ← 3.12
├── README.md
├── src/
│   └── afya_assist_agent/
│       ├── __init__.py
│       ├── __main__.py              ← `python -m afya_assist_agent`
│       ├── config.py                ← Settings + load_settings()
│       ├── llm.py                   ← build_llm() → ChatOpenAI
│       ├── agent.py                 ← build_agent() → Deep Agent
│       └── server.py                ← FastMCP + tool ask_agent + main()
└── tests/
    ├── test_config.py
    ├── test_llm.py
    └── test_server.py
```

**Boundary:** o agent não importa nada de `packages/` (TypeScript). A única
interface com o mundo externo é o endpoint MCP em
`http://<host>:<port>/mcp`.

**Porta default:** `4003` (não colide com `mcp-forms`/`mcp-consultations`).

**Atualização no root do repo:**

- `.gitignore` raiz ganha entradas Python: `__pycache__/`, `.venv/`,
  `*.egg-info/`, `.pytest_cache/`, `.ruff_cache/`.
- `package.json` raiz **não** muda (não entra em `workspaces` nem em `dev`).
- `README.md` raiz ganha uma menção curta ao novo app e ao fato de ele
  rodar separadamente.

## 4. Componentes

### 4.1 `config.py`

`Settings` é um `dataclass(frozen=True)` puro (stdlib). `load_settings()`
chama `python_dotenv.load_dotenv()` (no-op se não houver `.env`), lê do
env, valida obrigatórias, lança `ValueError` claro se faltar algo.

Campos:

| Campo | Env | Obrigatória | Default |
|---|---|---|---|
| `databricks_base_url` | `DATABRICKS_BASE_URL` | sim | — |
| `databricks_token` | `DATABRICKS_TOKEN` | sim | — |
| `model` | `DATABRICKS_MODEL` | sim | — |
| `host` | `MCP_AGENT_HOST` | não | `127.0.0.1` |
| `port` | `MCP_AGENT_PORT` | não | `4003` |
| `log_level` | `LOG_LEVEL` | não | `INFO` |

### 4.2 `llm.py`

Função pura `build_llm(settings: Settings) -> ChatOpenAI`. Não faz I/O.

```python
def build_llm(settings: Settings) -> ChatOpenAI:
    return ChatOpenAI(
        model=settings.model,
        base_url=settings.databricks_base_url,
        api_key=settings.databricks_token,
        temperature=0,
    )
```

### 4.3 `agent.py`

```python
INSTRUCTIONS = """Você é o Afya Assist Agent, um assistente clínico em
desenvolvimento. Responda em português, de forma concisa, citando
limitações quando não tiver evidência. Esta é uma versão inicial."""

def build_agent(llm):
    return create_deep_agent(model=llm, instructions=INSTRUCTIONS)
```

Sem `tools=[]` extras e sem `subagents=[]` nesta versão. O Deep Agent já
inclui suas built-ins (planning, virtual file system) por default.

### 4.4 `server.py`

- Carrega `Settings`, constrói `llm` e `agent` no startup do processo.
- Instancia `FastMCP("afya-assist-agent", stateless_http=True, json_response=True)`.
- Expõe uma única tool:

```python
@mcp.tool()
async def ask_agent(query: str) -> str:
    """Envia uma pergunta para o Afya Assist Agent e retorna a resposta."""
    try:
        result = await agent.ainvoke(
            {"messages": [{"role": "user", "content": query}]}
        )
        return result["messages"][-1].content
    except Exception as e:
        logger.exception("ask_agent failed")
        return f"[error] {type(e).__name__}: {e}"
```

- `main()`:
  ```python
  logging.basicConfig(level=settings.log_level)
  mcp.run(
      transport="streamable-http",
      host=settings.host,
      port=settings.port,
      streamable_http_path="/mcp",
  )
  ```

### 4.5 `__main__.py`

```python
from afya_assist_agent.server import main

if __name__ == "__main__":
    main()
```

Combinado com `[project.scripts] afya-assist-agent = "afya_assist_agent.server:main"`
no `pyproject.toml`, permite tanto `python -m afya_assist_agent` quanto
`uv run afya-assist-agent`.

## 5. Fluxo de dados

```
Cliente MCP (Inspector / curl / futuramente apps/chat)
    │  JSON-RPC tools/call ask_agent { query }
    ▼
FastMCP @ :4003/mcp  (streamable-http, stateless)
    │  async handler
    ▼
ask_agent(query)
    │  agent.ainvoke({"messages":[{"role":"user","content":query}]})
    ▼
Deep Agent (LangGraph compilado)
    │  ChatOpenAI → POST {DATABRICKS_BASE_URL}/chat/completions
    ▼
Databricks Model Serving
    │
    ▼
result["messages"][-1].content  →  string  →  JSON-RPC response
```

Stateless: cada chamada cria um run novo. Sem `thread_id` / sem
checkpointer nesta versão.

## 6. Tratamento de erros

| Camada | Erro | Comportamento |
|---|---|---|
| `load_settings()` | env obrigatória faltando | `raise ValueError` no startup. Falha cedo. |
| `ask_agent` | exceção do LLM (timeout, 401, rate limit) | Captura, loga via `logging.exception`, devolve `"[error] <Type>: <msg>"` como string. Não propaga para o MCP. |
| FastMCP | erro de protocolo | Tratado pelo SDK. Sem custom handling. |

**Logging:** `logging.basicConfig(level=settings.log_level)` no `main()`.
Sem JSON estruturado nesta versão. Sem audit log NDJSON (será adicionado
quando integrarmos com `apps/chat`, mirroring o padrão de
`audit-logs/<ns>.ndjson` dos outros MCPs).

## 7. Testes

Filosofia: testar o que pode quebrar de forma não-óbvia. Não duplicar o
que o SDK já cobre.

| Teste | Verifica | Mocking |
|---|---|---|
| `test_config::test_load_settings_ok` | env válida → `Settings` populado | `monkeypatch.setenv` |
| `test_config::test_load_settings_missing_token` | env faltando → `ValueError` | idem |
| `test_config::test_port_default` | sem `MCP_AGENT_PORT` → 4003 | idem |
| `test_llm::test_build_llm_passes_databricks_params` | `ChatOpenAI` recebe `base_url`/`api_key`/`model` corretos | `monkeypatch.setattr` em `ChatOpenAI` |
| `test_server::test_ask_agent_returns_last_message` | tool retorna `result["messages"][-1].content` | agent mock |
| `test_server::test_ask_agent_returns_error_string_on_exception` | exceção do agent → string `"[error] ..."`, não propaga | agent mock que `raise` |

**Não testado** nesta versão (por decisão deliberada):

- Chamada real ao Databricks (I/O + custo, sem ganho).
- `build_agent` em si (chamada direta para `create_deep_agent`; teste seria tautológico).
- O transport HTTP do FastMCP (responsabilidade do SDK).

**Runner:** `pytest` + `pytest-asyncio`, configurados no `pyproject.toml`.
**Lint/format:** `ruff` (`uv run ruff check` / `uv run ruff format`).

## 8. Smoke test manual (no README)

Pré-requisitos: `uv` instalado, `.env` preenchido a partir de `.env.example`.

```bash
cd apps/afya-assist-agent
uv sync
cp .env.example .env   # editar Databricks vars
uv run afya-assist-agent
# em outro terminal:
npx @modelcontextprotocol/inspector http://127.0.0.1:4003/mcp
# listar tools → chamar ask_agent com query "olá"
```

## 9. Dependências Python (a confirmar versões no plano)

- `mcp` (SDK Python oficial, FastMCP) — runtime.
- `deepagents` — runtime.
- `langchain-openai` — runtime (provê `ChatOpenAI`).
- `python-dotenv` — runtime (carrega `.env` em `load_settings`).
- `pytest`, `pytest-asyncio`, `ruff` — dev.

Versões exatas serão fixadas no `pyproject.toml` durante o plano (último
patch das majors atuais quando o plano for escrito).

## 10. Fora de escopo (follow-ups conhecidos)

- Registrar em `MCP_ENDPOINTS` do `apps/chat` (próximo passo natural).
- Sub-agents e tools custom (PubMed, FHIR, etc.).
- Checkpointer/`thread_id` para conversas multi-turn.
- Audit log NDJSON em `audit-logs/<ns>.ndjson`.
- Dockerfile / containerização.
- Observabilidade estruturada (JSON logs, tracing).

## 11. Critérios de pronto

- `cd apps/afya-assist-agent && uv sync` instala sem erro.
- `uv run pytest` passa.
- `uv run ruff check` passa.
- `uv run afya-assist-agent` sobe e responde a `tools/list` no MCP Inspector apontando para `http://127.0.0.1:4003/mcp`.
- Chamada manual à tool `ask_agent` no Inspector retorna texto do Databricks (com `.env` válido) ou string `"[error] ..."` (com env inválido) — em nenhum caso o servidor cai.
- `.gitignore` raiz ignora artefatos Python.
- README do app explica setup, env vars e smoke test.
