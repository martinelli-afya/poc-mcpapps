# afya-assist-agent ↔ whitebook-agent via A2A

**Data:** 2026-05-21
**Status:** Design aprovado, aguardando plano de implementação

## Contexto

O monorepo `mcp-forms` hospeda dois agentes Python irmãos rodando Deep
Agents sobre Databricks Model Serving:

- `apps/afya-assist-agent/` — porta 4003, expõe a tool MCP
  `consult_clinical_protocol` via FastMCP streamable-http. Pode carregar
  MCPs externos dinamicamente a partir de YAMLs em `mcps/` (cada MCP
  vira um subagent do Deep Agent) e skills `.md` em `skills/`.
- `apps/whitebook-agent/` — espelha estrutura idêntica. Hoje também
  expõe FastMCP em `/mcp`.

Hoje os dois são MCP servers que um client (Claude Desktop, Inspector)
precisa configurar. O objetivo deste design é fazer o
`afya-assist-agent` falar diretamente com o `whitebook-agent` **sem
passar pelo client**, usando o protocolo **A2A (Google Agent2Agent)**.
A integração deve ser **declarativa e dinâmica**, espelhando o padrão
hoje em uso para MCPs (YAMLs em pasta + loader que materializa
subagents do Deep Agent).

## Decisões tomadas

| # | Pergunta | Decisão |
|---|----------|---------|
| 1 | Protocolo | A2A real (Google), via SDK `a2a-python` |
| 2 | Escopo no whitebook | **Substitui** MCP por A2A (whitebook deixa de ser MCP server) |
| 3 | Layout no afya | Pasta nova `apps/afya-assist-agent/a2a/` + loader `a2a.py` análogo a `mcps.py` |
| 4 | Modelo no Deep Agent | Cada endpoint A2A vira **um subagent** do Deep Agent com uma tool única `send_message` (espelha padrão MCP) |

### Alternativas descartadas

- **MCP-como-MCP** (whitebook MCP, afya consome como MCP): zero código
  novo, mas o requisito explícito era A2A.
- **A2A coexistindo com MCP no whitebook**: dobra superfície de teste e
  manutenção sem benefício.
- **Pasta unificada `agents/` ou `type` field em `mcps/`**: mistura dois
  protocolos no mesmo loader; preferimos separação por pasta.
- **Tool flat única por endpoint** ou **uma tool por skill remota**:
  quebra o padrão "subagent" hoje em uso para MCPs.

## Arquitetura

```
[Claude Desktop]                                  [Whitebook Deep Agent]
       │ MCP                                              │
       ▼                                       ┌──────────┴──────────┐
[afya-assist-agent]                            │ Databricks LLM      │
  FastMCP /mcp (4003)                          │ MCPs internos       │
  Deep Agent                                   │   (consultations,   │
  ├── subagents MCP (mcps/*.yml — já existe)   │    forms)           │
  └── subagents A2A (a2a/*.yml — NOVO) ─── A2A ┤ skills/*.md         │
                                          │    └──────────┬──────────┘
                                          ▼               │
                              [whitebook-agent]           │
                              A2A server (4004)           │
                              /.well-known/agent-card.json
                              / (JSON-RPC: message/send, tasks/get, ...)
```

Pontos-chave:

- Whitebook deixa de servir MCP e passa a servir A2A na porta 4004. O
  *core* (Deep Agent, Databricks, MCPs internos, skills) **permanece
  intacto** — só a camada de transporte externo muda.
- O Agent Card NÃO é um arquivo no repo. É uma rota HTTP servida em
  runtime pelo `a2a-sdk` em `GET /.well-known/agent-card.json`. O JSON
  é montado em código a partir da config do whitebook.
- O afya ganha um loader `a2a.py` que espelha 1:1 o
  `mcps.py` atual: lê YAMLs, valida, expande `${ENV}`, conecta no Agent
  Card remoto, embrulha cada endpoint como um subagent do Deep Agent
  com uma tool `send_message`.
- Subagents MCP e A2A convivem na **mesma** lista passada para
  `create_deep_agent(subagents=...)`. A `tool_description` do
  `consult_clinical_protocol` lista capacidades dos dois lados com o
  mesmo formato (`## name\ndescription`) — nenhuma mudança em
  `build_tool_description` (já recebe lista plana de subagent dicts).
- Comunicação 100% via rede A2A — afya e whitebook **não** se importam
  por código Python.

## Whitebook-agent (A2A server)

### server.py — substituição do FastMCP

`server.py` passa a montar:

1. um `AgentExecutor` que pega a mensagem do A2A, chama
   `agent.ainvoke(...)` (mesma chamada de hoje), e empurra a resposta no
   `event_queue` do SDK;
2. um `AgentCard` declarando **1 skill** (`consult_clinical_protocol`)
   — preservando o contrato semântico atual da tool MCP;
3. um `A2AStarletteApplication` que serve
   `/.well-known/agent-card.json` + JSON-RPC em `/`.

Esqueleto (verificado contra `a2a-sdk` v1.0.3):

```python
# apps/whitebook-agent/src/whitebook_agent/server.py
from a2a.helpers import new_text_artifact, new_text_message
from a2a.server.agent_execution import AgentExecutor, RequestContext
from a2a.server.events import EventQueue
from a2a.server.request_handlers import DefaultRequestHandler
from a2a.server.routes import create_agent_card_routes, create_jsonrpc_routes
from a2a.server.tasks import InMemoryTaskStore, TaskUpdater
from a2a.types import AgentCard, AgentCapabilities, AgentInterface, AgentSkill
from starlette.applications import Starlette
import uvicorn

class WhitebookExecutor(AgentExecutor):
    def __init__(self, agent): self._agent = agent

    async def execute(self, ctx: RequestContext, queue: EventQueue) -> None:
        updater = TaskUpdater(queue, ctx.task_id, ctx.context_id)
        await updater.start_work()
        try:
            result = await self._agent.ainvoke(
                {"messages": [{"role": "user", "content": ctx.get_user_input()}]}
            )
            final = result["messages"][-1].content
            artifact = new_text_artifact(name="response", text=final)
            await updater.add_artifact(parts=list(artifact.parts), name="response")
            await updater.complete()
        except Exception as e:
            await updater.failed(
                message=new_text_message(text=f"[error] {type(e).__name__}: {e}")
            )

    async def cancel(self, ctx, queue):
        await TaskUpdater(queue, ctx.task_id, ctx.context_id).cancel()

def main() -> None:
    settings = load_settings()
    llm = build_llm(settings)
    mcp_specs = load_mcp_specs(settings.mcps_dir)
    subagents = asyncio.run(build_mcp_subagents(mcp_specs))
    skill_specs = load_skill_specs(settings.skills_dir)
    skills_root = materialize_skills(skill_specs)
    agent = build_agent(llm, subagents=subagents, skills_dir=skills_root)

    # Descrição publicada no Agent Card é a visão externa do whitebook
    # (capacidades + domínios cobertos pelos seus subagents/skills),
    # **não** a prosa "TOOL OBRIGATÓRIA..." do build_tool_description —
    # aquela prosa é orientação para o orquestrador do afya e fica do
    # lado de lá. Aqui derivamos uma descrição neutra a partir dos
    # nomes/descrições dos subagents internos + skills.
    card_skill_description = build_agent_card_skill_description(
        subagents, skill_specs=skill_specs
    )

    # v1.0+: AgentCard é protobuf; URL vai em supported_interfaces,
    # não como campo top-level.
    card = AgentCard(
        name="whitebook-agent",
        description="Agente clínico do whitebook com protocolos institucionais.",
        version="0.1.0",
        capabilities=AgentCapabilities(streaming=False),
        supported_interfaces=[
            AgentInterface(
                url=f"http://{settings.host}:{settings.port}/",
                protocol_binding="jsonrpc",
                protocol_version="1.0",
            )
        ],
        default_input_modes=["text/plain"],
        default_output_modes=["text/plain"],
        skills=[AgentSkill(
            id="consult_clinical_protocol",
            name="Consultar protocolo clínico",
            description=card_skill_description,
            tags=["clinical", "protocol"],
        )],
    )
    handler = DefaultRequestHandler(
        agent_executor=WhitebookExecutor(agent),
        task_store=InMemoryTaskStore(),
        agent_card=card,
    )
    routes = create_jsonrpc_routes(handler, rpc_url="/") + create_agent_card_routes(card)
    app = Starlette(routes=routes)
    uvicorn.run(app, host=settings.host, port=settings.port)
```

**v1.0.3 vs context7 doc:** o context7 mostrava um wrapper
`A2AStarletteApplication` que **não existe** na versão pinada. A v1.0+
expõe funções `create_*_routes` que retornam `starlette.Route` e você
monta a app Starlette manualmente. `TaskUpdater` também trocou:
`failed()` (passado, não `fail()`), e helpers `new_text_artifact()` /
`new_text_message()` substituem `Part(root=TextPart(text=...))`.
`AgentCard` agora é protobuf — kwargs funcionam, mas a URL vai em
`supported_interfaces`. **Detalhes descobertos durante o smoke test
T5:** (1) `protocol_binding` precisa ser uppercase `"JSONRPC"` (case-
sensitive — bate com `TransportProtocol.JSONRPC.value`); (2) o executor
deve enfileirar um Task event ANTES de qualquer status update via
`event_queue.enqueue_event(task)` (use `context.current_task` ou
`new_task_from_user_message(context.message)`); (3) no lado cliente,
`new_text_message` defaulta `role=ROLE_AGENT` — passar
`role=Role.ROLE_USER` explicitamente ao enviar (senão server rejeita
com "Message must be from a user").

### Arquivos quase inalterados

`agent.py`, `skills.py`, `llm.py`, `config.py` permanecem exatamente
iguais — são ortogonais ao transporte externo. O loader de MCPs
internos (consultations/forms) e o de skills continuam funcionando.

`mcps.py` ganha **uma** adição cirúrgica: a função
`build_agent_card_skill_description(subagents, skill_specs)` paralela
a `build_tool_description`. Mesmo formato de blocos (`## name\n
description`), sem o header "TOOL OBRIGATÓRIA..." — esse header
permanece exclusivo do lado MCP do afya. As duas funções podem
compartilhar o `_blocks(...)` interno.

### Configuração

- Porta padrão: **4004** (afya fica em 4003).
- Env vars renomeadas em `.env` / `.env.example`:
  - `MCP_AGENT_HOST` → `AGENT_HOST` (default `127.0.0.1`)
  - `MCP_AGENT_PORT` → `AGENT_PORT` (default `4004`)
- Restante (`DATABRICKS_*`, `LOG_LEVEL`, `MCPS_DIR`, `SKILLS_DIR`)
  inalterado.

### Dependências (`pyproject.toml`)

- **+** `a2a-sdk>=0.3` (versão exata pinada na implementação)
- **+** `uvicorn>=0.30` (se o SDK não trouxer transitivamente)
- **−** `mcp>=1.27.1` (servidor MCP deixa de ser necessário)
- **=** mantém `langchain-mcp-adapters` (continua sendo *client* MCP
  para consultations/forms internos)
- **=** mantém `deepagents`, `langchain-openai`, `pyyaml`,
  `python-dotenv`

### Modelo de erro

A2A modela falhas como Task com `status.state = "failed"`. Adotamos o
estilo idiomático: erros viram Task `failed` com a mensagem de erro em
`status.message`. O cliente do afya (próxima seção) decodifica os dois
estados (`completed` com `[error]` e `failed`) devolvendo texto pro
Deep Agent — o orquestrador sempre recebe string.

### Testes

- Tests existentes que afirmam shape MCP (`tools/list`, `tools/call`)
  são reescritos como tests A2A: `agent-card.json` válido,
  `message/send` retorna Task com o texto esperado.
- Tests de `agent.py`/`mcps.py`/`skills.py` intactos.
- Smoke test manual:

```bash
curl http://127.0.0.1:4004/.well-known/agent-card.json | jq
```

## Afya-assist-agent (A2A client + loader)

### a2a.py — novo módulo, espelha mcps.py

```python
# apps/afya-assist-agent/src/afya_assist_agent/a2a.py
from dataclasses import dataclass
from pathlib import Path

@dataclass(frozen=True)
class A2ASpec:
    name: str
    description: str
    url: str
    prompt: str | None
    headers: dict[str, str]

def load_a2a_specs(a2a_dir: Path) -> list[A2ASpec]:
    """Scan + parse + validate *.yml/.yaml. Skip+log on error.
    Reaproveita _expand_env / _NAME_RE / _YAML_SUFFIXES de _loader_utils.py."""

async def build_a2a_subagents(specs: list[A2ASpec]) -> list[dict]:
    """Por spec:
      1. GET {url}/.well-known/agent-card.json — valida alcançabilidade e
         enriquece descrição/prompt com skills publicadas.
      2. Constrói 1 LangChain Tool send_message(query: str) -> str que
         invoca A2A JSON-RPC message/send (a2a-sdk client), faz polling
         de tasks/get até estado terminal se necessário, devolve texto
         final. Erros A2A (failed/canceled) viram [error] ...
      3. Devolve dict no formato Deep Agents:
         { "name", "description", "system_prompt", "tools": [tool] }
    Skip+log em agente inalcançável ou Agent Card inválido."""
```

A tool `send_message` recebe o mesmo wrapper de logging
(`_attach_tool_logging` do `mcps.py`): args de entrada + resposta em
INFO, exceções em WARNING.

### Esquema YAML A2A

```yaml
# apps/afya-assist-agent/a2a/whitebook.yml
enabled: true
name: whitebook
description: |
  Agente A2A com protocolos clínicos institucionais do whitebook
  (triagem, CKD-EPI, etc.). Delegue para ele quando o caso clínico
  cair nessas áreas.
url: http://127.0.0.1:4004
# prompt: ...      # opcional, mesmo papel que em mcps/
# headers:         # opcional
#   Authorization: Bearer ${WHITEBOOK_TOKEN}
```

Validação idêntica à de `mcps.py`:

- `enabled` deve ser bool e true
- `name` deve casar `^[a-z0-9][a-z0-9_-]*$`
- `description`, `url` strings não-vazias
- `prompt` opcional, string
- `headers` opcional, dict com `${VAR}` expandidos (skip+log se var
  faltar)
- Nomes duplicados detectados e skipados

### config.py — novas envs

```python
@dataclass(frozen=True)
class Settings:
    ...
    mcps_dir: Path = Path("./mcps")
    a2a_dir: Path = Path("./a2a")              # NOVO
    skills_dir: Path = Path("./skills")
    a2a_request_timeout_s: int = 120           # NOVO
```

Env vars: `A2A_DIR` (default `./a2a`), `A2A_REQUEST_TIMEOUT_S` (default
`120`).

### server.py — fusão dos dois mundos

```python
def main() -> None:
    settings = load_settings()
    ...
    mcp_subagents = asyncio.run(build_mcp_subagents(load_mcp_specs(settings.mcps_dir)))
    a2a_subagents = asyncio.run(build_a2a_subagents(load_a2a_specs(settings.a2a_dir)))
    subagents = mcp_subagents + a2a_subagents
    logger.info(
        "loaded %d MCP + %d A2A subagent(s)",
        len(mcp_subagents),
        len(a2a_subagents),
    )

    skill_specs = load_skill_specs(settings.skills_dir)
    skills_root = materialize_skills(skill_specs)

    tool_description = build_tool_description(subagents, skill_specs=skill_specs)
    agent = build_agent(llm, subagents=subagents, skills_dir=skills_root)
    mcp = create_mcp_server(agent, ..., tool_description=tool_description)
    mcp.run(transport="streamable-http")
```

`build_tool_description` recebe a lista combinada — descrição visível
ao Claude Desktop lista MCPs e A2As com o mesmo formato. Zero mudança
em `mcps.py` ou `agent.py`.

### Dependências (`pyproject.toml`)

- **+** `a2a-sdk>=0.3` (lado client)
- Resto inalterado (`mcp`, `deepagents`, `langchain-openai`,
  `langchain-mcp-adapters`, `pyyaml`, `python-dotenv`)

### Refatoração mínima

Helpers usados pelos dois loaders (`_ENV_VAR_RE`, `_expand_env`,
`_NAME_RE`, `_YAML_SUFFIXES`) saem de `mcps.py` para
`_loader_utils.py` privado, importado pelos dois lados. Evita drift
entre `mcps.py` e `a2a.py`.

### Testes

Novos em `tests/test_a2a.py`:

- `load_a2a_specs`: parsing válido e inválido (campo faltando, name
  duplicado, env não-expandida) — paridade com `test_mcps.py`.
- `build_a2a_subagents`: mock do `a2a-sdk` client; testa unreachable,
  Agent Card inválido, happy-path.
- Integração: subir um stub A2A em fixture pytest e fazer roundtrip.

Smoke test manual end-to-end:

```bash
# Terminal 1
cd apps/whitebook-agent && uv run whitebook-agent

# Terminal 2
curl http://127.0.0.1:4004/.well-known/agent-card.json | jq

# Terminal 3
cd apps/afya-assist-agent && uv run afya-assist-agent

# Terminal 4
npx @modelcontextprotocol/inspector http://127.0.0.1:4003/mcp
# → tools/call consult_clinical_protocol → orquestrador delega via
#   tool `task` para subagent "whitebook" → A2A → whitebook responde
#   → texto chega de volta.
```

## Fluxo de dados e erros

### Caminho feliz

```
Claude Desktop
  │ MCP tools/call consult_clinical_protocol(query=...)
  ▼
afya-assist-agent (4003)
  └─ Deep Agent orquestrador
       │ tool="task" name="whitebook" message="<query>"
       ▼
     subagent "whitebook" (Deep Agents)
       │ tool="send_message" query="<query>"
       ▼
     a2a-sdk client → POST http://127.0.0.1:4004/   (JSON-RPC message/send)
       │
       ▼                                              whitebook-agent (4004)
     [Starlette + a2a-sdk routes]                     │
       │                                              ▼
       │                          WhitebookExecutor.execute(ctx, queue)
       │                          → agent.ainvoke({messages:[{user:query}]})
       │                          → queue.enqueue_event(text=final)
       │
       ◄── Task(state=completed, message.parts=[final_text])
       │
     send_message tool retorna `final_text`
       │
     subagent consolida → orquestrador consolida → resposta MCP
```

### Caminhos de erro

| Onde falha | Comportamento | Quem observa |
|---|---|---|
| whitebook down no startup do afya | `build_a2a_subagents` skip+log WARNING; afya sobe sem esse subagent (paridade com MCP unreachable hoje) | log do afya |
| whitebook down em runtime | `send_message` tool catch → retorna `[error] ConnectionError: ...` | orquestrador vê texto de erro, segue com ele |
| whitebook responde Task `failed` | tool inspeciona `status.state`, retorna `[error] <status.message>` | idem |
| Deep Agent do whitebook crasha dentro do `execute` | `WhitebookExecutor` catch → enqueue evento com `[error] ...` | client A2A recebe Task `completed` com texto de erro |
| `message/send` retorna Task não-terminal | tool faz polling `tasks/get` a cada 500ms até estado terminal ou timeout (`A2A_REQUEST_TIMEOUT_S`, default 120s) | timeout → `[error] timeout` |
| Agent Card inválido / 404 no startup | skip+log; subagent não é criado | log do afya |
| YAML inválido em `a2a/` (env não expandida, name duplicado, etc.) | skip+log WARNING (paridade com `mcps.py`) | log do afya |

Princípio mantido: **falhas externas não derrubam o processo**. Sempre
viram texto de erro no nível de tool/Task.

## Checklist de arquivos tocados

### `apps/whitebook-agent/`

- `src/whitebook_agent/server.py` — reescrito (FastMCP →
  Starlette + `create_jsonrpc_routes` + `create_agent_card_routes` +
  `AgentExecutor`)
- `src/whitebook_agent/mcps.py` — adicionar
  `build_agent_card_skill_description(...)` (paralela a
  `build_tool_description`, sem o header de orquestrador)
- `pyproject.toml` — **−** `mcp`; **+** `a2a-sdk`, `uvicorn`
- `.env.example` — renomear vars host/port; novo default 4004
- `README.md` — substituir seção "Smoke test via MCP Inspector" por
  curl no Agent Card + JSON-RPC; trocar "MCP server" → "A2A server"
- `tests/` — reescrever testes de transporte; manter testes de
  `agent.py` / `mcps.py` / `skills.py`
- `uv.lock` — regerado

### `apps/afya-assist-agent/`

- `src/afya_assist_agent/a2a.py` — **NOVO** (loader + builder de
  subagents, espelha `mcps.py`)
- `src/afya_assist_agent/_loader_utils.py` — **NOVO** (helpers
  compartilhados)
- `src/afya_assist_agent/mcps.py` — pequena: importar helpers do
  módulo novo
- `src/afya_assist_agent/config.py` — adicionar `a2a_dir` e
  `a2a_request_timeout_s`
- `src/afya_assist_agent/server.py` — chamar `load_a2a_specs` +
  `build_a2a_subagents`; concatenar com `mcp_subagents`; log
  atualizado
- `a2a/whitebook.yml` — **NOVO** (exemplo apontando para
  `http://127.0.0.1:4004`)
- `a2a/README.md` — **NOVO** (schema + exemplos, espelha
  `mcps/README.md`)
- `pyproject.toml` — **+** `a2a-sdk`
- `.env.example` — **+** `A2A_DIR=./a2a` e `A2A_REQUEST_TIMEOUT_S=120`
- `README.md` — nova seção "Agentes A2A externos" paralela a "MCPs
  externos"
- `tests/test_a2a.py` — **NOVO** (paridade com `test_mcps.py`)
- `uv.lock` — regerado

### Raiz

Nenhuma mudança. Nenhum dos dois agentes participa do `bun run dev`
(READMEs explicitam isso).

## Critérios de aceitação

1. `whitebook-agent` sobe em `127.0.0.1:4004`; `curl
   http://127.0.0.1:4004/.well-known/agent-card.json` retorna JSON
   válido com `name=whitebook-agent` e ≥ 1 skill.
2. `afya-assist-agent` com `a2a/whitebook.yml` enabled sobe e loga
   `loaded 0 MCP + 1 A2A subagent(s)` (ou ≥1).
3. Chamada `consult_clinical_protocol` no afya com query de domínio
   clínico delega para o subagent `whitebook` via A2A e retorna texto.
4. Se whitebook estiver offline, afya sobe normalmente (sem o subagent)
   e em runtime devolve `[error] ...` em vez de crashar.
5. Tests passam em ambos os apps (`uv run pytest -v` e `uv run ruff
   check`).
