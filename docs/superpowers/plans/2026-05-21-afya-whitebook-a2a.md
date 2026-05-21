# afya↔whitebook A2A Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Convert `whitebook-agent` from MCP server to A2A server (Google A2A protocol) and add a dynamic A2A loader to `afya-assist-agent` (config-driven, mirroring the existing `mcps/` pattern), so the afya orchestrator delegates clinical queries to the whitebook agent directly — no MCP client in the middle.

**Architecture:** Whitebook drops FastMCP and serves `A2AStarletteApplication` (JSON-RPC + Agent Card on `/.well-known/agent-card.json`) on port 4004. Afya gains a new `a2a.py` loader analogous to `mcps.py` — YAMLs in `apps/afya-assist-agent/a2a/`, each becomes a Deep Agent subagent with one `send_message` tool wrapping the `a2a-sdk` client. Both MCP and A2A subagents are merged into a single list passed to `create_deep_agent`.

**Tech Stack:** Python 3.12, `a2a-sdk` ≥1.0 (server + client), `uvicorn`, FastAPI/Starlette (transitive via a2a-sdk), Deep Agents (LangGraph), pytest + AsyncMock.

**Spec reference:** [docs/superpowers/specs/2026-05-21-afya-whitebook-a2a-design.md](../specs/2026-05-21-afya-whitebook-a2a-design.md)

**A2A SDK API verified against:** `a2a-sdk` v1.0.3 (current PyPI, official Google `a2aproject/a2a-python`). Server uses `AgentExecutor` + `TaskUpdater` pattern, app composed manually via Starlette + `create_jsonrpc_routes` + `create_agent_card_routes` (no `A2AStarletteApplication` wrapper). `AgentCard` is **protobuf** — URL goes inside `supported_interfaces=[AgentInterface(url=..., protocol_binding=..., protocol_version=...)]`, not as a top-level field. Use `a2a.helpers.new_text_artifact()` / `new_text_message()` to build payloads (no `TextPart` import). `TaskUpdater.failed()` (past tense), not `.fail()`. Client uses `a2a.client.create_client(url)` returning `Client`; `send_message(SendMessageRequest)` yields `AsyncIterator[StreamResponse]` where each `StreamResponse` is a protobuf with a `oneof` of `task | message | status_update | artifact_update`.

---

## File map

**`apps/whitebook-agent/`** (mutated)
- `src/whitebook_agent/server.py` — full rewrite (FastMCP → A2A)
- `src/whitebook_agent/mcps.py` — add one function
- `pyproject.toml` — swap deps
- `.env.example` — rename host/port vars, new port 4004
- `README.md` — replace MCP smoke test section with A2A curl
- `tests/test_server.py` — replace MCP tests with A2A tests
- `tests/test_mcps.py` — add test for new function

**`apps/afya-assist-agent/`** (additive)
- `src/afya_assist_agent/_loader_utils.py` — NEW (shared helpers)
- `src/afya_assist_agent/mcps.py` — small refactor (use new helpers)
- `src/afya_assist_agent/a2a.py` — NEW (spec + loader + subagent builder)
- `src/afya_assist_agent/config.py` — add `a2a_dir` + `a2a_request_timeout_s`
- `src/afya_assist_agent/server.py` — wire A2A subagents next to MCP
- `a2a/whitebook.yml` — NEW (example config)
- `a2a/README.md` — NEW (schema doc)
- `pyproject.toml` — add `a2a-sdk`
- `.env.example` — add `A2A_DIR`, `A2A_REQUEST_TIMEOUT_S`
- `README.md` — add "Agentes A2A externos" section
- `tests/test_a2a.py` — NEW
- `tests/test_mcps.py` — update imports (helpers moved)
- `tests/test_config.py` — add a2a settings cases

---

## Task 1: Add a2a-sdk + uvicorn to whitebook pyproject

Get the new SDK installed first so subsequent tasks can import it. `mcp` dep stays for now (still imported by current `server.py`) — removed in Task 4 after the rewrite.

**Files:**
- Modify: `apps/whitebook-agent/pyproject.toml`

- [ ] **Step 1: Add a2a-sdk and uvicorn under `[project] dependencies`**

```toml
# apps/whitebook-agent/pyproject.toml — only `dependencies` shown
dependencies = [
    "mcp>=1.27.1",
    "deepagents>=0.6.1",
    "langchain-openai>=1.2.1",
    "langchain-mcp-adapters>=0.1.6",
    "pyyaml>=6.0.2",
    "python-dotenv>=1.2.2",
    "a2a-sdk>=1.0.0",
    "uvicorn>=0.30",
]
```

- [ ] **Step 2: Sync deps**

```bash
cd apps/whitebook-agent && uv sync
```

Expected: lockfile updates; `a2a-sdk` and `uvicorn` (and transitive `starlette`/`fastapi`) appear under `uv.lock`.

- [ ] **Step 3: Confirm imports work**

```bash
cd apps/whitebook-agent && uv run python -c "from a2a.server.routes import create_jsonrpc_routes, create_agent_card_routes; from a2a.server.agent_execution import AgentExecutor; from a2a.server.tasks import TaskUpdater, InMemoryTaskStore; from a2a.server.request_handlers import DefaultRequestHandler; from a2a.types import AgentCard, AgentInterface, AgentSkill, AgentCapabilities; from a2a.helpers import new_text_artifact, new_text_message; print('ok')"
```

Expected: prints `ok`. If `ImportError`, the SDK API has moved again — open `https://github.com/a2aproject/a2a-python` to find current paths and report back BLOCKED.

- [ ] **Step 4: Existing tests still pass**

```bash
cd apps/whitebook-agent && uv run pytest -v
```

Expected: all existing tests green (we haven't changed any code yet).

- [ ] **Step 5: Commit**

```bash
git add apps/whitebook-agent/pyproject.toml apps/whitebook-agent/uv.lock
git commit -m "chore(whitebook-agent): add a2a-sdk and uvicorn deps"
```

---

## Task 2: Add `build_agent_card_skill_description` to whitebook mcps.py

The Agent Card published by whitebook needs a neutral description of its capabilities — NOT the orchestrator-bait header `BASE_TOOL_DESCRIPTION` uses. Add a parallel function that produces just the capability blocks.

**Files:**
- Modify: `apps/whitebook-agent/src/whitebook_agent/mcps.py`
- Test: `apps/whitebook-agent/tests/test_mcps.py`

- [ ] **Step 1: Write the failing test**

Append at the end of `apps/whitebook-agent/tests/test_mcps.py`:

```python
def test_build_agent_card_skill_description_empty_returns_base():
    from whitebook_agent.mcps import (
        BASE_TOOL_DESCRIPTION,
        build_agent_card_skill_description,
    )

    assert build_agent_card_skill_description([], skill_specs=None) == BASE_TOOL_DESCRIPTION


def test_build_agent_card_skill_description_lists_subagents_and_skills():
    from types import SimpleNamespace

    from whitebook_agent.mcps import build_agent_card_skill_description

    subagents = [
        {"name": "mcp-forms", "description": "Faz cálculos clínicos."},
        {"name": "mcp-consultations", "description": "Lista consultas."},
    ]
    skills = [SimpleNamespace(name="triagem", description="Organiza sintomas.")]

    out = build_agent_card_skill_description(subagents, skill_specs=skills)

    assert "## mcp-forms\nFaz cálculos clínicos." in out
    assert "## mcp-consultations\nLista consultas." in out
    assert "## triagem\nOrganiza sintomas." in out
    # Must NOT contain the orchestrator-bait header from build_tool_description
    assert "TOOL OBRIGATÓRIA" not in out
```

- [ ] **Step 2: Run to verify failure**

```bash
cd apps/whitebook-agent && uv run pytest tests/test_mcps.py::test_build_agent_card_skill_description_empty_returns_base -v
```

Expected: `ImportError: cannot import name 'build_agent_card_skill_description'`.

- [ ] **Step 3: Implement**

Append at the bottom of `apps/whitebook-agent/src/whitebook_agent/mcps.py`:

```python
def build_agent_card_skill_description(subagents: list[dict], skill_specs=None) -> str:
    """Compose a NEUTRAL description of this agent's capabilities for
    publication in the A2A Agent Card.

    Unlike `build_tool_description`, this does NOT prepend the
    orchestrator-facing "TOOL OBRIGATÓRIA..." prose — that prose is the
    afya orchestrator's instruction to ITSELF on how to route, and has
    no business leaking into the whitebook Agent Card consumed by other
    agents.

    With no subagents and no skills, returns BASE_TOOL_DESCRIPTION
    (matches the legacy minimal-description behavior).
    """
    skill_specs = skill_specs or []
    if not subagents and not skill_specs:
        return BASE_TOOL_DESCRIPTION

    blocks = [
        f"## {sub['name']}\n{sub['description'].strip()}"
        for sub in subagents
    ]
    blocks.extend(
        f"## {s.name}\n{s.description.strip()}"
        for s in skill_specs
    )
    return "\n\n".join(blocks)
```

- [ ] **Step 4: Run to verify pass**

```bash
cd apps/whitebook-agent && uv run pytest tests/test_mcps.py -v
```

Expected: all tests green, including the two new ones.

- [ ] **Step 5: Commit**

```bash
git add apps/whitebook-agent/src/whitebook_agent/mcps.py apps/whitebook-agent/tests/test_mcps.py
git commit -m "feat(whitebook-agent): add build_agent_card_skill_description helper"
```

---

## Task 3: Rewrite whitebook server.py — A2A executor + app + card

The big one. Replace FastMCP with `A2AStarletteApplication` + `WhitebookExecutor` (AgentExecutor subclass). Preserve `_invoke_agent` semantics: log query, catch errors, log skill usage. The MCP-shape tests in `test_server.py` are replaced with A2A-shape tests.

**Files:**
- Modify: `apps/whitebook-agent/src/whitebook_agent/server.py` (full rewrite)
- Modify: `apps/whitebook-agent/tests/test_server.py` (replace MCP tests)

- [ ] **Step 1: Write the failing tests**

Replace the ENTIRE contents of `apps/whitebook-agent/tests/test_server.py` with:

```python
from __future__ import annotations

from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest

from whitebook_agent.server import (
    WhitebookExecutor,
    _log_skill_usage,
    build_agent_card,
)


@pytest.mark.asyncio
async def test_executor_emits_final_text_via_task_updater(monkeypatch):
    """Happy path: start_work → add_artifact(parts derived from final
    text via new_text_artifact) → complete."""
    agent = SimpleNamespace(
        ainvoke=AsyncMock(
            return_value={
                "messages": [
                    SimpleNamespace(content="(user echo)"),
                    SimpleNamespace(content="resposta final"),
                ]
            }
        )
    )
    executor = WhitebookExecutor(agent)
    ctx = SimpleNamespace(get_user_input=lambda: "olá", task_id="t1", context_id="c1")
    queue = SimpleNamespace()

    captured = {}

    class FakeUpdater:
        def __init__(self, q, task_id, context_id):
            captured["task_id"] = task_id
        async def start_work(self): captured.setdefault("events", []).append("start")
        async def add_artifact(self, parts, name=None, **kw):
            captured.setdefault("events", []).append("artifact")
            captured["parts"] = list(parts)
            captured["artifact_name"] = name
        async def complete(self): captured.setdefault("events", []).append("complete")
        async def failed(self, message=None):
            captured.setdefault("events", []).append(("failed", message))
        async def cancel(self): pass

    import whitebook_agent.server as srv
    monkeypatch.setattr(srv, "TaskUpdater", FakeUpdater)
    await executor.execute(ctx, queue)

    assert captured["events"] == ["start", "artifact", "complete"]
    # new_text_artifact puts the text inside parts[0].text (protobuf field)
    parts = captured["parts"]
    assert len(parts) >= 1
    assert any(getattr(p, "text", "") == "resposta final" for p in parts)
    agent.ainvoke.assert_awaited_once_with(
        {"messages": [{"role": "user", "content": "olá"}]}
    )


@pytest.mark.asyncio
async def test_executor_marks_task_failed_on_exception(monkeypatch):
    agent = SimpleNamespace(ainvoke=AsyncMock(side_effect=RuntimeError("boom")))
    executor = WhitebookExecutor(agent)
    ctx = SimpleNamespace(get_user_input=lambda: "x", task_id="t1", context_id="c1")
    queue = SimpleNamespace()
    captured = {}

    class FakeUpdater:
        def __init__(self, *a, **kw): pass
        async def start_work(self): captured.setdefault("events", []).append("start")
        async def add_artifact(self, parts, name=None, **kw): captured.setdefault("events", []).append("artifact")
        async def complete(self): captured.setdefault("events", []).append("complete")
        async def failed(self, message=None):
            captured.setdefault("events", []).append("failed")
            # message is an a2a protobuf Message; extract text from parts
            txt_parts = [getattr(p, "text", "") for p in (message.parts if message else [])]
            captured["fail_text"] = " ".join(t for t in txt_parts if t)
        async def cancel(self): pass

    import whitebook_agent.server as srv
    monkeypatch.setattr(srv, "TaskUpdater", FakeUpdater)
    await executor.execute(ctx, queue)

    assert "failed" in captured["events"]
    assert "complete" not in captured["events"]
    assert "RuntimeError" in captured["fail_text"]
    assert "boom" in captured["fail_text"]


@pytest.mark.asyncio
async def test_executor_marks_task_failed_when_agent_emits_no_messages(monkeypatch):
    agent = SimpleNamespace(ainvoke=AsyncMock(return_value={"messages": []}))
    executor = WhitebookExecutor(agent)
    ctx = SimpleNamespace(get_user_input=lambda: "x", task_id="t1", context_id="c1")
    queue = SimpleNamespace()
    captured = {}

    class FakeUpdater:
        def __init__(self, *a, **kw): pass
        async def start_work(self): pass
        async def add_artifact(self, parts, name=None, **kw): captured["artifact"] = True
        async def complete(self): captured["complete"] = True
        async def failed(self, message=None):
            captured["fail_text"] = " ".join(
                getattr(p, "text", "") for p in (message.parts if message else [])
            )
        async def cancel(self): pass

    import whitebook_agent.server as srv
    monkeypatch.setattr(srv, "TaskUpdater", FakeUpdater)
    await executor.execute(ctx, queue)

    assert "ValueError" in captured.get("fail_text", "")
    assert "no messages" in captured.get("fail_text", "")
    assert "complete" not in captured


def test_build_agent_card_publishes_one_skill_with_capability_description():
    """The Agent Card must declare the consult_clinical_protocol skill
    and embed the URL via supported_interfaces (v1.0+ protobuf shape)."""
    card = build_agent_card(
        host="127.0.0.1",
        port=4004,
        subagents=[{"name": "mcp-forms", "description": "Cálculos."}],
        skill_specs=[],
    )
    assert card.name == "whitebook-agent"
    # v1.0+ : url is on AgentInterface inside supported_interfaces
    assert any(
        "http://127.0.0.1:4004" in iface.url for iface in card.supported_interfaces
    )
    assert len(card.skills) == 1
    skill = card.skills[0]
    assert skill.id == "consult_clinical_protocol"
    assert "mcp-forms" in skill.description
    assert "Cálculos." in skill.description
    assert "TOOL OBRIGATÓRIA" not in skill.description


def test_log_skill_usage_logs_one_line_per_skill_consultation(caplog):
    """Inherited from the prior MCP server — skill-usage tracing
    must keep working in the A2A version."""
    msg = SimpleNamespace(
        content="",
        tool_calls=[
            {
                "name": "read_file",
                "args": {"file_path": "/tmp/wb-skills-x/triagem/SKILL.md"},
                "id": "c1",
            },
        ],
    )
    final = SimpleNamespace(content="ok", tool_calls=[])
    with caplog.at_level("INFO", logger="whitebook_agent.server"):
        _log_skill_usage([msg, final])
    assert any("used skill=triagem" in r.message for r in caplog.records)
```

- [ ] **Step 2: Run to verify failure**

```bash
cd apps/whitebook-agent && uv run pytest tests/test_server.py -v
```

Expected: `ImportError` for `WhitebookExecutor` / `build_agent_card` (server.py still has the old MCP shape).

- [ ] **Step 3: Implement — full rewrite of server.py**

Replace the ENTIRE contents of `apps/whitebook-agent/src/whitebook_agent/server.py` with:

```python
"""A2A server exposing the Whitebook Deep Agent.

Publishes (v1.0+ a2a-sdk shape):
- GET  /.well-known/agent-card.json   — Agent Card (capabilities discovery)
- POST /                              — JSON-RPC: message/send, tasks/get, ...

The Deep Agent itself (LangGraph, Databricks LLM, internal MCPs/skills)
is unchanged — only the outermost transport differs.
"""
from __future__ import annotations

import asyncio
import logging
from pathlib import PurePosixPath

import uvicorn
from a2a.helpers import new_text_artifact, new_text_message
from a2a.server.agent_execution import AgentExecutor, RequestContext
from a2a.server.events import EventQueue
from a2a.server.request_handlers import DefaultRequestHandler
from a2a.server.routes import create_agent_card_routes, create_jsonrpc_routes
from a2a.server.tasks import InMemoryTaskStore, TaskUpdater
from a2a.types import (
    AgentCapabilities,
    AgentCard,
    AgentInterface,
    AgentSkill,
)
from starlette.applications import Starlette

from whitebook_agent.agent import build_agent
from whitebook_agent.config import load_settings
from whitebook_agent.llm import build_llm
from whitebook_agent.mcps import (
    build_agent_card_skill_description,
    build_mcp_subagents,
    load_mcp_specs,
)
from whitebook_agent.skills import load_skill_specs, materialize_skills

logger = logging.getLogger(__name__)


class WhitebookExecutor(AgentExecutor):
    """Bridges A2A protocol calls into the Deep Agent.

    For each `message/send`, drives a Task through its lifecycle via
    `TaskUpdater`: start_work → add_artifact(parts from
    `new_text_artifact`) → complete. On any error, marks the Task
    `failed` with a Message containing `[error] Type: msg` (protobuf
    note: `failed`, not `fail`)."""

    def __init__(self, agent) -> None:
        self._agent = agent

    async def execute(self, context: RequestContext, event_queue: EventQueue) -> None:
        query = context.get_user_input()
        logger.info("consult_clinical_protocol query=%r", query)
        updater = TaskUpdater(event_queue, context.task_id, context.context_id)
        await updater.start_work()
        try:
            result = await self._agent.ainvoke(
                {"messages": [{"role": "user", "content": query}]}
            )
            messages = result.get("messages", [])
            if not messages:
                raise ValueError("agent returned no messages")
            _log_skill_usage(messages)
            final = messages[-1].content
            logger.info("consult_clinical_protocol response=%r", final)
            artifact = new_text_artifact(name="response", text=final)
            await updater.add_artifact(parts=list(artifact.parts), name="response")
            await updater.complete()
        except Exception as e:  # noqa: BLE001 — boundary catch by design
            logger.exception("consult_clinical_protocol failed")
            await updater.failed(
                message=new_text_message(text=f"[error] {type(e).__name__}: {e}")
            )

    async def cancel(self, context: RequestContext, event_queue: EventQueue) -> None:
        # No long-running work to interrupt today — Deep Agent invocations
        # complete synchronously inside `execute`. If we later add streaming,
        # this is where we'd plumb a cancellation token.
        updater = TaskUpdater(event_queue, context.task_id, context.context_id)
        await updater.cancel()


def _log_skill_usage(messages) -> None:
    """Emit one INFO log line per skill the agent consulted via
    progressive disclosure (read_file on a .../SKILL.md path)."""
    for msg in messages:
        tool_calls = getattr(msg, "tool_calls", None) or []
        for call in tool_calls:
            if not isinstance(call, dict) or call.get("name") != "read_file":
                continue
            args = call.get("args") or {}
            path = args.get("file_path") or args.get("path") or ""
            if not path or PurePosixPath(path).name != "SKILL.md":
                continue
            skill_name = PurePosixPath(path).parent.name
            logger.info(
                "consult_clinical_protocol used skill=%s path=%s",
                skill_name,
                path,
            )


def build_agent_card(
    *,
    host: str,
    port: int,
    subagents: list[dict],
    skill_specs,
) -> AgentCard:
    """Materialize the Agent Card (v1.0+ protobuf shape).

    In v1.0+, the agent's URL goes inside `supported_interfaces` (a list
    of `AgentInterface`), each declaring its `url`, `protocol_binding`
    and `protocol_version`. AgentCard itself has no top-level `url`."""
    description = build_agent_card_skill_description(subagents, skill_specs=skill_specs)
    return AgentCard(
        name="whitebook-agent",
        description="Agente clínico do whitebook com protocolos institucionais.",
        version="0.1.0",
        capabilities=AgentCapabilities(streaming=False),
        supported_interfaces=[
            AgentInterface(
                url=f"http://{host}:{port}/",
                protocol_binding="jsonrpc",
                protocol_version="1.0",
            )
        ],
        default_input_modes=["text/plain"],
        default_output_modes=["text/plain"],
        skills=[
            AgentSkill(
                id="consult_clinical_protocol",
                name="Consultar protocolo clínico",
                description=description,
                tags=["clinical", "protocol"],
            )
        ],
    )


def main() -> None:
    """Process entry point: load settings, build agent, run A2A server."""
    settings = load_settings()
    logging.basicConfig(level=settings.log_level)
    llm = build_llm(settings)

    specs = load_mcp_specs(settings.mcps_dir)
    subagents = asyncio.run(build_mcp_subagents(specs))
    logger.info(
        "loaded %d MCP subagent(s): %s",
        len(subagents),
        [s["name"] for s in subagents],
    )

    skill_specs = load_skill_specs(settings.skills_dir)
    skills_root = materialize_skills(skill_specs)
    if skills_root is not None:
        logger.info(
            "loaded %d skill(s): %s",
            len(skill_specs),
            [s.name for s in skill_specs],
        )
    elif skill_specs:
        logger.warning("skills materialization failed; running without skills")

    agent = build_agent(llm, subagents=subagents, skills_dir=skills_root)
    card = build_agent_card(
        host=settings.host,
        port=settings.port,
        subagents=subagents,
        skill_specs=skill_specs,
    )
    logger.info(
        "whitebook Agent Card skill description (%d chars):\n%s\n%s\n%s",
        len(card.skills[0].description),
        "-" * 72,
        card.skills[0].description,
        "-" * 72,
    )

    handler = DefaultRequestHandler(
        agent_executor=WhitebookExecutor(agent),
        task_store=InMemoryTaskStore(),
        agent_card=card,
    )
    routes = (
        create_jsonrpc_routes(handler, rpc_url="/")
        + create_agent_card_routes(card)
    )
    app = Starlette(routes=routes)

    logger.info(
        "whitebook-agent model=%s listening on %s:%d (A2A)",
        settings.model,
        settings.host,
        settings.port,
    )
    try:
        uvicorn.run(app, host=settings.host, port=settings.port)
    except KeyboardInterrupt:
        logger.info("whitebook-agent shutting down")
```

**SDK API NOTES (v1.0.3) — discovered during T5 smoke testing:**
- No `A2AStarletteApplication` — compose Starlette manually via `create_jsonrpc_routes` + `create_agent_card_routes`.
- `DefaultRequestHandler` ctor takes `agent_card=` (required in v1.0+).
- `AgentCard.url` is gone — use `supported_interfaces=[AgentInterface(url=..., protocol_binding="JSONRPC", protocol_version="1.0")]`. **`protocol_binding` must be UPPERCASE `"JSONRPC"`** (matches `TransportProtocol.JSONRPC.value` enum in `a2a.utils.constants`); lowercase fails with `ValueError: no compatible transports found` on the client side.
- `TaskUpdater.failed(...)` is the verb (past tense), not `fail()`.
- `add_artifact(parts=..., name=...)` — `parts` is a list of `Part` protobufs (we get them from `new_text_artifact(...)`.parts).
- The `failed()` and `cancel()` methods both take an optional `message: a2a_pb2.Message` — build via `new_text_message(text=...)`.
- **The executor MUST enqueue a Task event before any `TaskUpdater` status update.** Pattern:
  ```python
  task = context.current_task or new_task_from_user_message(context.message)
  await event_queue.enqueue_event(task)
  updater = TaskUpdater(event_queue, task.id, task.context_id)
  await updater.start_work()
  ```
  Without the explicit `enqueue_event(task)`, the framework's `_handle_task_modification_event` raises `InvalidAgentResponseError: Agent should enqueue Task before TaskStatusUpdateEvent event`.
- **Client side:** `new_text_message(text=...)` defaults `role=ROLE_AGENT`. When *sending* a message from the client, pass `role=Role.ROLE_USER` explicitly, otherwise the server rejects with `InternalError: Message must be from a user`.

- [ ] **Step 4: Run tests to verify they pass**

```bash
cd apps/whitebook-agent && uv run pytest tests/test_server.py -v
```

Expected: all 5 tests pass. If `TaskUpdater` is imported from a different path in your pinned `a2a-sdk` version, fix the import line and re-run.

- [ ] **Step 5: Full test suite + lint**

```bash
cd apps/whitebook-agent && uv run pytest -v && uv run ruff check src tests
```

Expected: all green.

- [ ] **Step 6: Commit**

```bash
git add apps/whitebook-agent/src/whitebook_agent/server.py apps/whitebook-agent/tests/test_server.py
git commit -m "feat(whitebook-agent)!: serve A2A (AgentExecutor + AgentCard) instead of MCP"
```

The `!` denotes a breaking change to the external contract — anyone consuming this as an MCP needs to switch transport.

---

## Task 4: Whitebook finalization — env, deps, README

Three small finishing touches: rename env vars (the `MCP_` prefix is now misleading), drop the `mcp` dep, update the README's smoke-test section to use curl against the Agent Card.

**Files:**
- Modify: `apps/whitebook-agent/.env.example`
- Modify: `apps/whitebook-agent/src/whitebook_agent/config.py`
- Modify: `apps/whitebook-agent/tests/test_config.py`
- Modify: `apps/whitebook-agent/pyproject.toml`
- Modify: `apps/whitebook-agent/README.md`

- [ ] **Step 1: Update `.env.example`**

Open `apps/whitebook-agent/.env.example` and replace any `MCP_AGENT_HOST=...` line with `AGENT_HOST=127.0.0.1` and any `MCP_AGENT_PORT=...` line with `AGENT_PORT=4004`. If those lines don't exist, add them next to other env vars.

- [ ] **Step 2: Update `config.py`**

In `apps/whitebook-agent/src/whitebook_agent/config.py`, change the env var lookups:

```python
# Replace:
port_raw = os.environ.get("MCP_AGENT_PORT", "4003")
# ...
host=os.environ.get("MCP_AGENT_HOST", "127.0.0.1"),

# With:
port_raw = os.environ.get("AGENT_PORT", "4004")
# ...
host=os.environ.get("AGENT_HOST", "127.0.0.1"),
```

And update the error message in the `ValueError` raise to mention `AGENT_PORT`.

- [ ] **Step 3: Update `test_config.py` to use the new env var names**

`grep -rn 'MCP_AGENT_' apps/whitebook-agent/tests/test_config.py` and replace each hit with the new name (`MCP_AGENT_HOST` → `AGENT_HOST`, `MCP_AGENT_PORT` → `AGENT_PORT`). Also bump any default-port assertions from `4003` to `4004`.

- [ ] **Step 4: Drop `mcp` dep from pyproject**

In `apps/whitebook-agent/pyproject.toml`, remove the line `"mcp>=1.27.1",` from `dependencies`. Run:

```bash
cd apps/whitebook-agent && uv sync
```

Expected: `mcp` no longer in `uv.lock`. (We keep `langchain-mcp-adapters` — that's the *client* MCP lib for whitebook's own downstream MCPs.)

- [ ] **Step 5: Update `README.md`**

In `apps/whitebook-agent/README.md`:

1. Replace the docstring/intro line "MCP server em Python..." with: "A2A server em Python (Deep Agents/LangGraph) que expõe um Agent Card (`/.well-known/agent-card.json`) e atende JSON-RPC A2A em `/`, encaminhando perguntas ao Deep Agent rodando sobre o Databricks Model Serving."

2. Replace the env-vars table rows for `MCP_AGENT_HOST`/`MCP_AGENT_PORT` with `AGENT_HOST` (default `127.0.0.1`) and `AGENT_PORT` (default `4004`).

3. Update the "Saída esperada" log snippet to: `INFO:whitebook_agent.server:whitebook-agent model=... listening on 127.0.0.1:4004 (A2A)`.

4. Replace the entire `## Smoke test manual (via MCP Inspector)` section with:

````markdown
## Smoke test manual (A2A)

Em outro terminal, com o servidor rodando:

```bash
# 1. Agent Card (descoberta)
curl http://127.0.0.1:4004/.well-known/agent-card.json | jq
```

Esperado: JSON com `name=whitebook-agent`, `skills[0].id=consult_clinical_protocol`
e `supportedInterfaces[0].url` apontando para `http://127.0.0.1:4004/`.

```bash
# 2. Mandar uma mensagem usando o cliente Python do a2a-sdk
#    (mais robusto do que montar JSON-RPC à mão, já que o shape do
#    protobuf JSON pode variar entre versões).
uv run python -c "
import asyncio
from a2a.client import create_client
from a2a.helpers import new_text_message
from a2a.types import Role, SendMessageRequest, TaskState

async def main():
    client = await create_client('http://127.0.0.1:4004/')
    req = SendMessageRequest(
        message=new_text_message(text='olá', role=Role.ROLE_USER)
    )
    async for resp in client.send_message(req):
        if resp.HasField('task'):
            print('task.state =', resp.task.status.state)
            for art in resp.task.artifacts:
                for p in art.parts:
                    print('artifact text:', p.text)
            break
        elif resp.HasField('message'):
            for p in resp.message.parts:
                print('message text:', p.text)
            break

asyncio.run(main())
"
```

Resposta esperada: `task.state = TASK_STATE_COMPLETED` (ou
`TASK_STATE_FAILED` se credenciais Databricks forem inválidas, com o
`[error] ...` no `task.status.message`).
````

- [ ] **Step 6: Run tests + lint**

```bash
cd apps/whitebook-agent && uv run pytest -v && uv run ruff check src tests
```

Expected: all green.

- [ ] **Step 7: Commit**

```bash
git add apps/whitebook-agent/.env.example apps/whitebook-agent/src/whitebook_agent/config.py apps/whitebook-agent/tests/test_config.py apps/whitebook-agent/pyproject.toml apps/whitebook-agent/uv.lock apps/whitebook-agent/README.md
git commit -m "chore(whitebook-agent): rename env vars, drop mcp dep, update README for A2A"
```

---

## Task 5: Whitebook standalone smoke test

Checkpoint before touching the afya side. Confirms whitebook serves an A2A Agent Card and answers a JSON-RPC `message/send`.

**Files:** none (manual verification).

- [ ] **Step 1: Start whitebook**

In a terminal:

```bash
cd apps/whitebook-agent && uv run whitebook-agent
```

Expected: log line `whitebook-agent model=... listening on 127.0.0.1:4004 (A2A)` and the process stays running.

- [ ] **Step 2: Hit the Agent Card**

In a second terminal:

```bash
curl -s http://127.0.0.1:4004/.well-known/agent-card.json | jq '{name, skills: [.skills[].id], interfaces: [.supportedInterfaces[].url]}'
```

Expected: JSON with `name=whitebook-agent`, `skills` containing `"consult_clinical_protocol"`, and at least one entry in `supportedInterfaces[].url` pointing at `http://127.0.0.1:4004/`.

- [ ] **Step 3: Send a message via the a2a-sdk Python client**

The v1.0+ a2a-sdk uses protobuf-encoded JSON-RPC payloads, so the safest smoke test is via the Python client instead of hand-built curl JSON:

```bash
cd apps/whitebook-agent && uv run python -c "
import asyncio
from a2a.client import create_client
from a2a.helpers import new_text_message
from a2a.types import Role, SendMessageRequest

async def main():
    client = await create_client('http://127.0.0.1:4004/')
    req = SendMessageRequest(
        message=new_text_message(text='olá', role=Role.ROLE_USER)
    )
    async for resp in client.send_message(req):
        if resp.HasField('task'):
            print('state =', resp.task.status.state)
            for art in resp.task.artifacts:
                for p in art.parts:
                    print('text:', p.text)
            break

asyncio.run(main())
"
```

Expected: `state = TASK_STATE_COMPLETED` (or `TASK_STATE_FAILED` with a `[error] ...` in the status message — still a passing smoke test for the transport).

- [ ] **Step 4: Stop whitebook** (Ctrl-C).

No commit — this is a checkpoint.

---

## Task 6: Extract shared loader helpers to afya `_loader_utils.py`

DRY: `_ENV_VAR_RE`, `_expand_env`, `_NAME_RE`, `_YAML_SUFFIXES` are about to be used by both `mcps.py` and the new `a2a.py`. Move them to a private module both can import.

**Files:**
- Create: `apps/afya-assist-agent/src/afya_assist_agent/_loader_utils.py`
- Modify: `apps/afya-assist-agent/src/afya_assist_agent/mcps.py` (import from new module)
- Modify: `apps/afya-assist-agent/tests/test_mcps.py` (imports may stay if re-exported, or update)

- [ ] **Step 1: Create `_loader_utils.py`**

Create `apps/afya-assist-agent/src/afya_assist_agent/_loader_utils.py`:

```python
"""Shared helpers for YAML-driven spec loaders (mcps.py and a2a.py).

Kept private to the package — these are implementation details, not a
public API. If we ever sprout a third loader, those helpers stay here."""
from __future__ import annotations

import os
import re

_ENV_VAR_RE = re.compile(r"\$\{([A-Za-z_][A-Za-z0-9_]*)\}")
_NAME_RE = re.compile(r"^[a-z0-9][a-z0-9_-]*$")
_YAML_SUFFIXES = {".yml", ".yaml"}


def _expand_env(value: str) -> str | None:
    """Expand `${VAR}` references in *value*.

    Returns the expanded string, or ``None`` if any referenced env var
    is unset. Callers treat ``None`` as "skip this spec"."""
    missing: list[str] = []

    def replace(match: re.Match[str]) -> str:
        var = match.group(1)
        val = os.environ.get(var)
        if val is None:
            missing.append(var)
            return ""
        return val

    result = _ENV_VAR_RE.sub(replace, value)
    if missing:
        return None
    return result
```

- [ ] **Step 2: Update `mcps.py` to import from the new module**

In `apps/afya-assist-agent/src/afya_assist_agent/mcps.py`:

1. Delete the three top-level definitions (`_ENV_VAR_RE`, `_expand_env`, `_NAME_RE`, `_YAML_SUFFIXES`) and the now-unused `import os, re` (keep them if other code in the file uses them — likely not).
2. Add at the top of the file (after other imports):

```python
from afya_assist_agent._loader_utils import (
    _NAME_RE,
    _YAML_SUFFIXES,
    _expand_env,
)
```

Re-export `_expand_env` at module level so existing test `from afya_assist_agent.mcps import _expand_env` keeps working:

```python
# Re-export for backwards compatibility with existing tests.
__all__ = ["_expand_env", ...]  # extend if there's an existing __all__
```

If no `__all__` exists, you can skip — `from module import _name` works as long as `_name` is bound in the module's namespace, which the `from ... import _expand_env` line already does.

- [ ] **Step 3: Run existing afya tests to confirm nothing broke**

```bash
cd apps/afya-assist-agent && uv run pytest -v
```

Expected: all green. If `test_mcps.py` fails on imports, adjust step 2 (the `from afya_assist_agent.mcps import _expand_env` re-export).

- [ ] **Step 4: Lint**

```bash
cd apps/afya-assist-agent && uv run ruff check src tests
```

Expected: green.

- [ ] **Step 5: Commit**

```bash
git add apps/afya-assist-agent/src/afya_assist_agent/_loader_utils.py apps/afya-assist-agent/src/afya_assist_agent/mcps.py
git commit -m "refactor(afya-assist-agent): extract shared YAML loader helpers to _loader_utils"
```

---

## Task 7: Add a2a settings + a2a-sdk dep to afya

**Files:**
- Modify: `apps/afya-assist-agent/src/afya_assist_agent/config.py`
- Modify: `apps/afya-assist-agent/tests/test_config.py`
- Modify: `apps/afya-assist-agent/pyproject.toml`

- [ ] **Step 1: Write failing tests for the new settings**

Append to `apps/afya-assist-agent/tests/test_config.py`:

```python
def test_load_settings_defaults_a2a_dir_to_app_a2a(monkeypatch, tmp_path):
    monkeypatch.setenv("DATABRICKS_BASE_URL", "https://x.example/serving-endpoints")
    monkeypatch.setenv("DATABRICKS_TOKEN", "dapi-xxx")
    monkeypatch.setenv("DATABRICKS_MODEL", "any-model")
    monkeypatch.delenv("A2A_DIR", raising=False)
    monkeypatch.delenv("A2A_REQUEST_TIMEOUT_S", raising=False)

    from afya_assist_agent.config import load_settings

    s = load_settings()
    assert s.a2a_dir.name == "a2a"
    assert s.a2a_request_timeout_s == 120


def test_load_settings_a2a_dir_overridden_by_env(monkeypatch, tmp_path):
    monkeypatch.setenv("DATABRICKS_BASE_URL", "https://x.example/serving-endpoints")
    monkeypatch.setenv("DATABRICKS_TOKEN", "dapi-xxx")
    monkeypatch.setenv("DATABRICKS_MODEL", "any-model")
    monkeypatch.setenv("A2A_DIR", str(tmp_path))
    monkeypatch.setenv("A2A_REQUEST_TIMEOUT_S", "45")

    from afya_assist_agent.config import load_settings

    s = load_settings()
    assert s.a2a_dir == tmp_path
    assert s.a2a_request_timeout_s == 45


def test_load_settings_a2a_request_timeout_must_be_int(monkeypatch):
    monkeypatch.setenv("DATABRICKS_BASE_URL", "https://x.example/serving-endpoints")
    monkeypatch.setenv("DATABRICKS_TOKEN", "dapi-xxx")
    monkeypatch.setenv("DATABRICKS_MODEL", "any-model")
    monkeypatch.setenv("A2A_REQUEST_TIMEOUT_S", "not-a-number")

    import pytest
    from afya_assist_agent.config import load_settings

    with pytest.raises(ValueError, match="A2A_REQUEST_TIMEOUT_S"):
        load_settings()
```

- [ ] **Step 2: Run to verify failure**

```bash
cd apps/afya-assist-agent && uv run pytest tests/test_config.py::test_load_settings_defaults_a2a_dir_to_app_a2a -v
```

Expected: `AttributeError: 'Settings' object has no attribute 'a2a_dir'`.

- [ ] **Step 3: Implement settings changes**

Edit `apps/afya-assist-agent/src/afya_assist_agent/config.py`:

```python
# Add near the other _DEFAULT_*_DIR constants:
_DEFAULT_A2A_DIR = _APP_ROOT / "a2a"

# Extend the dataclass:
@dataclass(frozen=True)
class Settings:
    databricks_base_url: str
    databricks_token: str
    model: str
    host: str
    port: int
    log_level: str
    mcps_dir: Path
    skills_dir: Path
    a2a_dir: Path
    a2a_request_timeout_s: int
```

Inside `load_settings()`, add (after the `skills_dir_raw` block):

```python
    a2a_dir_raw = os.environ.get("A2A_DIR")
    a2a_dir = Path(a2a_dir_raw) if a2a_dir_raw else _DEFAULT_A2A_DIR

    timeout_raw = os.environ.get("A2A_REQUEST_TIMEOUT_S", "120")
    try:
        a2a_request_timeout_s = int(timeout_raw)
    except ValueError as e:
        raise ValueError(
            f"A2A_REQUEST_TIMEOUT_S must be an integer, got {timeout_raw!r}"
        ) from e
```

And extend the `return Settings(...)` call:

```python
    return Settings(
        ...
        skills_dir=skills_dir,
        a2a_dir=a2a_dir,
        a2a_request_timeout_s=a2a_request_timeout_s,
    )
```

- [ ] **Step 4: Run config tests to verify pass**

```bash
cd apps/afya-assist-agent && uv run pytest tests/test_config.py -v
```

Expected: all green.

- [ ] **Step 5: Add `a2a-sdk` dep**

Edit `apps/afya-assist-agent/pyproject.toml`, add `"a2a-sdk>=1.0.0",` to `dependencies`.

```bash
cd apps/afya-assist-agent && uv sync
```

Verify client imports:

```bash
uv run python -c "from a2a.client import create_client; from a2a.types import Message, Part, TextPart, Role; print('ok')"
```

Expected: prints `ok`.

- [ ] **Step 6: Commit**

```bash
git add apps/afya-assist-agent/src/afya_assist_agent/config.py apps/afya-assist-agent/tests/test_config.py apps/afya-assist-agent/pyproject.toml apps/afya-assist-agent/uv.lock
git commit -m "feat(afya-assist-agent): add a2a_dir/a2a_request_timeout_s settings and a2a-sdk dep"
```

---

## Task 8: A2A spec dataclass + `load_a2a_specs` loader

Build the `a2a.py` module in two phases. Phase 1 (this task): the YAML loader and `A2ASpec` dataclass. Phase 2 (Task 9): the subagent builder + send_message tool.

**Files:**
- Create: `apps/afya-assist-agent/src/afya_assist_agent/a2a.py`
- Create: `apps/afya-assist-agent/tests/test_a2a.py`

- [ ] **Step 1: Write the failing tests**

Create `apps/afya-assist-agent/tests/test_a2a.py`:

```python
from __future__ import annotations

from pathlib import Path

import pytest

from afya_assist_agent.a2a import A2ASpec, load_a2a_specs


def _write(path: Path, body: str) -> None:
    path.write_text(body, encoding="utf-8")


def test_load_specs_empty_dir(tmp_path):
    assert load_a2a_specs(tmp_path) == []


def test_load_specs_missing_dir(tmp_path):
    assert load_a2a_specs(tmp_path / "nope") == []


def test_load_specs_valid_minimal(tmp_path):
    _write(
        tmp_path / "whitebook.yml",
        """\
enabled: true
name: whitebook
description: Agente clínico do whitebook.
url: http://127.0.0.1:4004
""",
    )
    specs = load_a2a_specs(tmp_path)
    assert specs == [
        A2ASpec(
            name="whitebook",
            description="Agente clínico do whitebook.",
            url="http://127.0.0.1:4004",
            prompt=None,
            headers={},
        )
    ]


def test_load_specs_with_prompt_and_headers(tmp_path, monkeypatch):
    monkeypatch.setenv("WB_TOKEN", "tok-abc")
    _write(
        tmp_path / "whitebook.yml",
        """\
enabled: true
name: whitebook
description: x
url: http://127.0.0.1:4004
prompt: |
  Você é o subagent whitebook.
headers:
  Authorization: Bearer ${WB_TOKEN}
""",
    )
    [spec] = load_a2a_specs(tmp_path)
    assert spec.prompt.startswith("Você é o subagent whitebook.")
    assert spec.headers == {"Authorization": "Bearer tok-abc"}


def test_load_specs_skips_disabled(tmp_path):
    _write(
        tmp_path / "off.yml",
        """\
enabled: false
name: off-agent
description: x
url: http://x
""",
    )
    assert load_a2a_specs(tmp_path) == []


def test_load_specs_skips_invalid_name(tmp_path):
    _write(
        tmp_path / "bad.yml",
        """\
enabled: true
name: BadName!
description: x
url: http://x
""",
    )
    assert load_a2a_specs(tmp_path) == []


def test_load_specs_skips_missing_required_field(tmp_path):
    _write(
        tmp_path / "no-url.yml",
        """\
enabled: true
name: a
description: x
""",
    )
    assert load_a2a_specs(tmp_path) == []


def test_load_specs_skips_when_env_var_missing(tmp_path, monkeypatch):
    monkeypatch.delenv("MISSING_TOK", raising=False)
    _write(
        tmp_path / "x.yml",
        """\
enabled: true
name: x
description: x
url: http://x
headers:
  Authorization: Bearer ${MISSING_TOK}
""",
    )
    assert load_a2a_specs(tmp_path) == []


def test_load_specs_skips_duplicate_names(tmp_path):
    _write(
        tmp_path / "a.yml",
        """\
enabled: true
name: dup
description: x
url: http://x
""",
    )
    _write(
        tmp_path / "b.yml",
        """\
enabled: true
name: dup
description: y
url: http://y
""",
    )
    specs = load_a2a_specs(tmp_path)
    assert [s.name for s in specs] == ["dup"]  # only first kept
```

- [ ] **Step 2: Run to verify failure**

```bash
cd apps/afya-assist-agent && uv run pytest tests/test_a2a.py -v
```

Expected: `ModuleNotFoundError: No module named 'afya_assist_agent.a2a'`.

- [ ] **Step 3: Create `a2a.py` Phase 1 — spec + loader only**

Create `apps/afya-assist-agent/src/afya_assist_agent/a2a.py`:

```python
"""Load A2A endpoint YAML configs and build Deep Agents subagent dicts.

Mirrors `mcps.py` 1:1 in shape — same YAML schema (`enabled`, `name`,
`description`, `url`, optional `prompt`, optional `headers` with
`${ENV}` expansion), same skip+log error policy. Difference: each spec
becomes an A2A subagent whose single tool sends a message to the
remote agent via JSON-RPC `message/send`."""
from __future__ import annotations

import logging
from dataclasses import dataclass
from pathlib import Path

import yaml

from afya_assist_agent._loader_utils import (
    _NAME_RE,
    _YAML_SUFFIXES,
    _expand_env,
)

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class A2ASpec:
    name: str
    description: str
    url: str
    prompt: str | None
    headers: dict[str, str]


def load_a2a_specs(a2a_dir: Path) -> list[A2ASpec]:
    """Scan + parse + validate every `*.yml` / `*.yaml` under *a2a_dir*.

    Returns the list of valid, enabled specs. Skip+log for every error;
    never raises."""
    if not a2a_dir.exists() or not a2a_dir.is_dir():
        logger.info("no A2A specs dir at %s", a2a_dir)
        return []

    paths = sorted(
        p for p in a2a_dir.iterdir()
        if p.is_file() and p.suffix in _YAML_SUFFIXES
    )

    specs: list[A2ASpec] = []
    seen_names: set[str] = set()
    for path in paths:
        spec = _parse_spec(path)
        if spec is None:
            continue
        if spec.name in seen_names:
            logger.warning("duplicate A2A name %r in %s, skipping", spec.name, path)
            continue
        seen_names.add(spec.name)
        specs.append(spec)

    if not specs:
        logger.info("no enabled A2A specs found at %s", a2a_dir)
    return specs


def _parse_spec(path: Path) -> A2ASpec | None:
    """Parse + validate one YAML. Returns None on any error (skip+log)."""
    try:
        raw = yaml.safe_load(path.read_text(encoding="utf-8"))
    except yaml.YAMLError as e:
        logger.warning("malformed YAML in %s: %s", path, e)
        return None

    if not isinstance(raw, dict):
        logger.warning("YAML root in %s is not a mapping, skipping", path)
        return None

    enabled = raw.get("enabled")
    if not isinstance(enabled, bool):
        logger.warning("`enabled` missing or not bool in %s, skipping", path)
        return None
    if not enabled:
        logger.debug("%s has enabled=false, skipping", path)
        return None

    name = raw.get("name")
    if not isinstance(name, str) or not _NAME_RE.match(name):
        logger.warning("invalid or missing `name` in %s, skipping", path)
        return None

    description = raw.get("description")
    if not isinstance(description, str) or not description.strip():
        logger.warning("invalid or missing `description` in %s, skipping", path)
        return None

    url = raw.get("url")
    if not isinstance(url, str) or not url.strip():
        logger.warning("invalid or missing `url` in %s, skipping", path)
        return None

    prompt_raw = raw.get("prompt")
    if prompt_raw is not None and not isinstance(prompt_raw, str):
        logger.warning("`prompt` in %s is not a string, skipping", path)
        return None

    headers_raw = raw.get("headers") or {}
    if not isinstance(headers_raw, dict):
        logger.warning("`headers` in %s is not a mapping, skipping", path)
        return None

    expanded_headers: dict[str, str] = {}
    for k, v in headers_raw.items():
        if not isinstance(k, str) or not isinstance(v, str):
            logger.warning(
                "header %r in %s has non-string key or value, skipping",
                k,
                path,
            )
            return None
        expanded = _expand_env(v)
        if expanded is None:
            logger.warning(
                "header %r in %s references an undefined env var, skipping",
                k,
                path,
            )
            return None
        expanded_headers[k] = expanded

    return A2ASpec(
        name=name,
        description=description,
        url=url,
        prompt=prompt_raw,
        headers=expanded_headers,
    )
```

- [ ] **Step 4: Run tests to verify pass**

```bash
cd apps/afya-assist-agent && uv run pytest tests/test_a2a.py -v
```

Expected: all 9 tests green.

- [ ] **Step 5: Lint**

```bash
cd apps/afya-assist-agent && uv run ruff check src tests
```

Expected: green.

- [ ] **Step 6: Commit**

```bash
git add apps/afya-assist-agent/src/afya_assist_agent/a2a.py apps/afya-assist-agent/tests/test_a2a.py
git commit -m "feat(afya-assist-agent): load A2A endpoint specs from YAML"
```

---

## Task 9: `build_a2a_subagents` — send_message tool wrapping a2a-sdk client

Phase 2 of `a2a.py`: turn each `A2ASpec` into a Deep Agents subagent dict whose single `tools` entry is a LangChain Tool that sends a message via A2A and returns the final text. Uses `MessageSendConfiguration(blocking=True)` to avoid manual polling.

**Files:**
- Modify: `apps/afya-assist-agent/src/afya_assist_agent/a2a.py`
- Modify: `apps/afya-assist-agent/tests/test_a2a.py`

- [ ] **Step 1: Write the failing tests**

Append to `apps/afya-assist-agent/tests/test_a2a.py`:

```python
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock


@pytest.mark.asyncio
async def test_build_subagents_returns_one_dict_per_reachable_spec(monkeypatch):
    """build_a2a_subagents fetches the Agent Card for each spec and
    returns a Deep Agents subagent dict with a send_message tool."""
    from afya_assist_agent import a2a as a2a_module

    spec = A2ASpec(
        name="whitebook",
        description="Agente clínico.",
        url="http://127.0.0.1:4004",
        prompt=None,
        headers={},
    )

    # Fake Agent Card fetch
    fake_card = SimpleNamespace(skills=[SimpleNamespace(id="x", name="X", description="desc x")])
    fetch_card_mock = AsyncMock(return_value=fake_card)
    monkeypatch.setattr(a2a_module, "_fetch_agent_card", fetch_card_mock)

    subagents = await a2a_module.build_a2a_subagents([spec], request_timeout_s=10)

    assert len(subagents) == 1
    sub = subagents[0]
    assert sub["name"] == "whitebook"
    assert "Agente clínico" in sub["description"]
    assert len(sub["tools"]) == 1
    tool = sub["tools"][0]
    assert tool.name == "send_message"


@pytest.mark.asyncio
async def test_build_subagents_skips_unreachable(monkeypatch, caplog):
    from afya_assist_agent import a2a as a2a_module

    spec = A2ASpec(name="x", description="d", url="http://nope", prompt=None, headers={})
    monkeypatch.setattr(
        a2a_module,
        "_fetch_agent_card",
        AsyncMock(side_effect=ConnectionError("refused")),
    )

    with caplog.at_level("WARNING", logger="afya_assist_agent.a2a"):
        subagents = await a2a_module.build_a2a_subagents([spec], request_timeout_s=10)

    assert subagents == []
    assert any("unreachable" in r.message for r in caplog.records)


@pytest.mark.asyncio
async def test_send_message_tool_returns_final_text(monkeypatch):
    """The send_message tool packages the query as a Message, calls
    client.send_message with blocking=True, and returns the text from
    the terminal Task's artifact."""
    from afya_assist_agent import a2a as a2a_module

    spec = A2ASpec(name="wb", description="d", url="http://wb", prompt=None, headers={})

    # Stub the Agent Card fetch
    monkeypatch.setattr(
        a2a_module,
        "_fetch_agent_card",
        AsyncMock(return_value=SimpleNamespace(skills=[])),
    )

    # Stub the client: send_message yields one StreamResponse whose
    # `task` field is a completed Task with the expected text.
    from a2a.types import TaskState

    def _has_field(field):
        return lambda name: name == field

    completed_task = SimpleNamespace(
        status=SimpleNamespace(state=TaskState.TASK_STATE_COMPLETED, message=None),
        artifacts=[
            SimpleNamespace(parts=[SimpleNamespace(text="resposta clínica")])
        ],
    )
    stream_response = SimpleNamespace(
        task=completed_task,
        HasField=_has_field("task"),
    )

    async def fake_send_message(request):
        yield stream_response

    fake_client = SimpleNamespace(send_message=fake_send_message, close=AsyncMock())
    monkeypatch.setattr(a2a_module, "_create_client", AsyncMock(return_value=fake_client))

    [sub] = await a2a_module.build_a2a_subagents([spec], request_timeout_s=10)
    tool = sub["tools"][0]

    result = await tool.coroutine(query="paciente com X")
    assert result == "resposta clínica"


@pytest.mark.asyncio
async def test_send_message_tool_returns_error_string_on_failed_task(monkeypatch):
    from afya_assist_agent import a2a as a2a_module

    spec = A2ASpec(name="wb", description="d", url="http://wb", prompt=None, headers={})
    monkeypatch.setattr(
        a2a_module,
        "_fetch_agent_card",
        AsyncMock(return_value=SimpleNamespace(skills=[])),
    )

    from a2a.types import TaskState

    failed_task = SimpleNamespace(
        status=SimpleNamespace(
            state=TaskState.TASK_STATE_FAILED,
            message=SimpleNamespace(
                parts=[SimpleNamespace(text="[error] RuntimeError: boom")]
            ),
            HasField=lambda name: name == "message",
        ),
        artifacts=[],
    )
    # The status object needs its OWN HasField because the code calls
    # `task.status.HasField("message")`. Attach via the inline lambda above.
    stream_response = SimpleNamespace(
        task=failed_task,
        HasField=lambda name: name == "task",
    )

    async def fake_send_message(request):
        yield stream_response

    fake_client = SimpleNamespace(send_message=fake_send_message, close=AsyncMock())
    monkeypatch.setattr(a2a_module, "_create_client", AsyncMock(return_value=fake_client))

    [sub] = await a2a_module.build_a2a_subagents([spec], request_timeout_s=10)
    result = await sub["tools"][0].coroutine(query="x")
    assert result.startswith("[error]")
    assert "boom" in result


@pytest.mark.asyncio
async def test_send_message_tool_returns_error_on_client_exception(monkeypatch):
    from afya_assist_agent import a2a as a2a_module

    spec = A2ASpec(name="wb", description="d", url="http://wb", prompt=None, headers={})
    monkeypatch.setattr(
        a2a_module,
        "_fetch_agent_card",
        AsyncMock(return_value=SimpleNamespace(skills=[])),
    )

    async def boom_send(request):
        raise ConnectionError("network down")
        yield  # unreachable; keeps this a valid async generator

    fake_client = SimpleNamespace(send_message=boom_send, close=AsyncMock())
    monkeypatch.setattr(a2a_module, "_create_client", AsyncMock(return_value=fake_client))

    [sub] = await a2a_module.build_a2a_subagents([spec], request_timeout_s=10)
    result = await sub["tools"][0].coroutine(query="x")
    assert result.startswith("[error]")
    assert "ConnectionError" in result
```

- [ ] **Step 2: Run to verify failure**

```bash
cd apps/afya-assist-agent && uv run pytest tests/test_a2a.py -v
```

Expected: `AttributeError` or `ImportError` on `build_a2a_subagents` / `_fetch_agent_card` / `_create_client`.

- [ ] **Step 3: Implement Phase 2 — append to `a2a.py`**

Append to `apps/afya-assist-agent/src/afya_assist_agent/a2a.py`:

```python
import httpx
from a2a.client import create_client
from a2a.helpers import new_text_message
from a2a.types import AgentCard, Role, SendMessageRequest, TaskState
from langchain_core.tools import tool as lc_tool


async def _fetch_agent_card(url: str, headers: dict[str, str], timeout_s: int) -> AgentCard:
    """GET the Agent Card from `{url}/.well-known/agent-card.json` and
    parse it via the a2a-sdk protobuf type. Raises on network/parse
    failure — `build_a2a_subagents` catches at the boundary."""
    well_known = url.rstrip("/") + "/.well-known/agent-card.json"
    async with httpx.AsyncClient(timeout=timeout_s, headers=headers) as http:
        resp = await http.get(well_known)
        resp.raise_for_status()
        # Card is published as protobuf JSON; AgentCard is a protobuf
        # message — parse with Protobuf JSON parser.
        from google.protobuf.json_format import Parse  # transitively available
        return Parse(resp.text, AgentCard())


async def _create_client(url: str, headers: dict[str, str]):
    """Thin wrapper around a2a.client.create_client so tests can patch
    it without touching the upstream API.

    NOTE: header propagation may need a custom httpx client; for the
    local POC where afya↔whitebook talks on loopback without auth,
    headers go unused. If we add auth later we'll pass them via
    `resolver_http_kwargs=` and a configured client."""
    return await create_client(url)


def _default_prompt(name: str, description: str, card_skill_descs: list[str]) -> str:
    """System prompt used when the YAML doesn't carry `prompt:`."""
    skills_text = ""
    if card_skill_descs:
        skills_text = "\n\nCapacidades publicadas pelo agente remoto:\n- " + "\n- ".join(
            card_skill_descs
        )
    return (
        f'Você é o subagent "{name}". {description.strip()}{skills_text}\n\n'
        "Para falar com o agente remoto, use a tool send_message. "
        "Encaminhe a mensagem do orquestrador literalmente."
    )


async def build_a2a_subagents(
    specs: list[A2ASpec],
    *,
    request_timeout_s: int = 120,
) -> list[dict]:
    """For each spec, fetch the Agent Card (skip+log on failure) and
    return a Deep Agents subagent dict with a single send_message tool."""
    if not specs:
        return []

    subagents: list[dict] = []
    for spec in specs:
        try:
            card = await _fetch_agent_card(spec.url, spec.headers, request_timeout_s)
        except Exception as e:  # noqa: BLE001 — external boundary
            logger.warning("A2A %s unreachable: %s", spec.name, e)
            continue

        skill_descs = [f"{s.name}: {s.description}" for s in (card.skills or [])]
        prompt = spec.prompt or _default_prompt(spec.name, spec.description, skill_descs)
        send_tool = _make_send_message_tool(
            agent_name=spec.name,
            url=spec.url,
            headers=spec.headers,
            timeout_s=request_timeout_s,
        )
        subagents.append(
            {
                "name": spec.name,
                "description": spec.description.strip(),
                "system_prompt": prompt,
                "tools": [send_tool],
            }
        )
    return subagents


def _make_send_message_tool(*, agent_name: str, url: str, headers: dict[str, str], timeout_s: int):
    """Build a LangChain tool whose `.coroutine` sends one A2A message
    and returns the final text (or `[error] ...`).

    Iterates over `client.send_message(SendMessageRequest)` which yields
    `StreamResponse` protobufs (oneof: task / message / status_update /
    artifact_update). We stop when we see a terminal Task or a direct
    Message response."""

    @lc_tool("send_message")
    async def send_message(query: str) -> str:
        """Envia a mensagem ao agente remoto via A2A e retorna o texto final."""
        logger.info("A2A[%s] send_message query=%r", agent_name, query)
        try:
            client = await _create_client(url, headers)
        except Exception as e:  # noqa: BLE001
            logger.warning("A2A[%s] client init failed: %s", agent_name, e)
            return f"[error] {type(e).__name__}: {e}"

        try:
            # new_text_message defaults role to ROLE_AGENT; the remote
            # rejects non-USER messages, so set role explicitly.
            request = SendMessageRequest(
                message=new_text_message(text=query, role=Role.ROLE_USER)
            )
            final_text: str | None = None
            error_text: str | None = None
            async for stream_response in client.send_message(request):
                # StreamResponse has a oneof: task | message | status_update | artifact_update.
                if stream_response.HasField("task"):
                    task = stream_response.task
                    state = task.status.state
                    if state == TaskState.TASK_STATE_FAILED:
                        msg_parts = (task.status.message.parts
                                     if task.status.HasField("message") else [])
                        msg_text = " ".join(
                            getattr(p, "text", "") for p in msg_parts
                        ).strip()
                        error_text = msg_text if msg_text.startswith("[error]") else (
                            f"[error] {msg_text}" if msg_text else "[error] task failed"
                        )
                        break
                    if state == TaskState.TASK_STATE_CANCELED:
                        error_text = "[error] task canceled"
                        break
                    if state == TaskState.TASK_STATE_COMPLETED:
                        for artifact in task.artifacts:
                            for p in artifact.parts:
                                text = getattr(p, "text", "")
                                if text:
                                    final_text = text
                        break
                elif stream_response.HasField("message"):
                    # Direct Message response (no Task lifecycle).
                    for p in stream_response.message.parts:
                        text = getattr(p, "text", "")
                        if text:
                            final_text = text
                    break
            result = error_text or final_text or "[error] no response from remote agent"
        except Exception as e:  # noqa: BLE001 — external boundary
            logger.warning("A2A[%s] send_message failed: %s", agent_name, e)
            result = f"[error] {type(e).__name__}: {e}"
        finally:
            close = getattr(client, "close", None)
            if close is not None:
                try:
                    close_result = close()
                    if hasattr(close_result, "__await__"):
                        await close_result
                except Exception:  # noqa: BLE001
                    pass

        logger.info("A2A[%s] send_message response=%r", agent_name, result)
        return result

    return send_message
```

**SDK API NOTES (v1.0.3, client side):**
- `Client.send_message(request: SendMessageRequest)` returns `AsyncIterator[StreamResponse]`. Each `StreamResponse` is a protobuf with a `oneof` — check via `HasField("task")` / `HasField("message")` / etc.
- `TaskState` is a protobuf enum: `TASK_STATE_COMPLETED`, `TASK_STATE_FAILED`, `TASK_STATE_CANCELED`, `TASK_STATE_WORKING`, etc.
- `Part` (protobuf) has direct fields `text`, `data`, `url`, etc. (oneof) — access via `p.text` directly.
- `Client.close()` may be sync or async depending on transport — guard with `inspect`/`hasattr __await__`.

- [ ] **Step 4: Run tests to verify pass**

```bash
cd apps/afya-assist-agent && uv run pytest tests/test_a2a.py -v
```

Expected: all 14 tests green. If a test fails on the precise structure of `(task, update)` events from the SDK, adjust the iteration code in `_make_send_message_tool` to match what the pinned `a2a-sdk` actually yields (the v1.0 doc shows `isinstance(event, tuple)` as the discriminator — that's what we coded for).

- [ ] **Step 5: Lint**

```bash
cd apps/afya-assist-agent && uv run ruff check src tests
```

- [ ] **Step 6: Commit**

```bash
git add apps/afya-assist-agent/src/afya_assist_agent/a2a.py apps/afya-assist-agent/tests/test_a2a.py
git commit -m "feat(afya-assist-agent): build A2A subagents with send_message tool (a2a-sdk client)"
```

---

## Task 10: Wire A2A subagents into afya `server.py`

Concat A2A subagents next to MCP subagents and pass the combined list to `build_agent`. `build_tool_description` already handles a flat list — no change there.

**Files:**
- Modify: `apps/afya-assist-agent/src/afya_assist_agent/server.py`
- Modify: `apps/afya-assist-agent/tests/test_server.py`

- [ ] **Step 1: Write a failing test**

Append to `apps/afya-assist-agent/tests/test_server.py`:

```python
def test_main_concatenates_mcp_and_a2a_subagents(monkeypatch, tmp_path):
    """server.main wires both MCP and A2A loaders, concatenating their
    subagent dicts before passing to build_agent."""
    from afya_assist_agent import server as srv

    # Capture what build_agent receives
    captured = {}

    def fake_build_agent(llm, subagents, skills_dir=None):
        captured["subagents"] = subagents
        return object()

    monkeypatch.setattr(srv, "build_agent", fake_build_agent)
    monkeypatch.setattr(srv, "build_llm", lambda s: object())
    monkeypatch.setattr(srv, "load_mcp_specs", lambda d: ["mcp_spec_placeholder"])
    monkeypatch.setattr(
        srv,
        "build_mcp_subagents",
        AsyncMock(return_value=[{"name": "mcp-forms", "description": "d", "system_prompt": "", "tools": []}]),
    )
    monkeypatch.setattr(srv, "load_a2a_specs", lambda d: ["a2a_spec_placeholder"])
    monkeypatch.setattr(
        srv,
        "build_a2a_subagents",
        AsyncMock(return_value=[{"name": "whitebook", "description": "d", "system_prompt": "", "tools": []}]),
    )
    monkeypatch.setattr(srv, "load_skill_specs", lambda d: [])
    monkeypatch.setattr(srv, "materialize_skills", lambda specs: None)

    fake_mcp = MagicMock()
    fake_mcp.run = MagicMock()
    monkeypatch.setattr(srv, "create_mcp_server", lambda agent, **kw: fake_mcp)

    # Stub settings (load_settings reads env)
    monkeypatch.setenv("DATABRICKS_BASE_URL", "https://x.example/serving-endpoints")
    monkeypatch.setenv("DATABRICKS_TOKEN", "dapi-xxx")
    monkeypatch.setenv("DATABRICKS_MODEL", "any-model")

    srv.main()

    names = [s["name"] for s in captured["subagents"]]
    assert names == ["mcp-forms", "whitebook"]
```

- [ ] **Step 2: Run to verify failure**

```bash
cd apps/afya-assist-agent && uv run pytest tests/test_server.py::test_main_concatenates_mcp_and_a2a_subagents -v
```

Expected: `AttributeError: module 'afya_assist_agent.server' has no attribute 'load_a2a_specs'` (or similar).

- [ ] **Step 3: Update `server.py`**

In `apps/afya-assist-agent/src/afya_assist_agent/server.py`:

1. Add imports near the top:

```python
from afya_assist_agent.a2a import build_a2a_subagents, load_a2a_specs
```

2. In `main()`, after the existing MCP loading block, insert:

```python
    a2a_specs = load_a2a_specs(settings.a2a_dir)
    a2a_subagents = asyncio.run(
        build_a2a_subagents(a2a_specs, request_timeout_s=settings.a2a_request_timeout_s)
    )
    logger.info(
        "loaded %d A2A subagent(s): %s",
        len(a2a_subagents),
        [s["name"] for s in a2a_subagents],
    )
    subagents = subagents + a2a_subagents  # MCP first, A2A after
```

3. The `build_agent(llm, subagents=subagents, ...)` line already uses `subagents` — no change there.

- [ ] **Step 4: Run tests to verify pass**

```bash
cd apps/afya-assist-agent && uv run pytest -v
```

Expected: all green.

- [ ] **Step 5: Lint**

```bash
cd apps/afya-assist-agent && uv run ruff check src tests
```

- [ ] **Step 6: Commit**

```bash
git add apps/afya-assist-agent/src/afya_assist_agent/server.py apps/afya-assist-agent/tests/test_server.py
git commit -m "feat(afya-assist-agent): load A2A subagents alongside MCP subagents in server"
```

---

## Task 11: Afya — example YAML, a2a/README.md, .env.example, README updates

Surface the new feature. Drop a sample `whitebook.yml` pointing at `localhost:4004`, document the schema, and expose the new env vars.

**Files:**
- Create: `apps/afya-assist-agent/a2a/whitebook.yml`
- Create: `apps/afya-assist-agent/a2a/README.md`
- Modify: `apps/afya-assist-agent/.env.example`
- Modify: `apps/afya-assist-agent/README.md`

- [ ] **Step 1: Create `a2a/whitebook.yml`**

```yaml
# apps/afya-assist-agent/a2a/whitebook.yml
enabled: true
name: whitebook
description: |
  Agente A2A com protocolos clínicos institucionais do whitebook
  (triagem, CKD-EPI, etc.). Delegue para ele quando o caso clínico
  cair nessas áreas.
url: http://127.0.0.1:4004
# prompt: ...        # opcional — system prompt do subagent
# headers:           # opcional — ${ENV} expandido
#   Authorization: Bearer ${WHITEBOOK_TOKEN}
```

- [ ] **Step 2: Create `a2a/README.md`**

```markdown
# A2A agents externos

Cada `.yml` / `.yaml` enabled vira um **subagent** do Deep Agent com
uma única tool `send_message`, conectado ao agente A2A remoto via
JSON-RPC `message/send`. Schema espelha o de `mcps/`.

## Schema

| Campo | Obrigatório | Tipo | Descrição |
|---|---|---|---|
| `enabled` | sim | bool | Se `false`, o spec é ignorado. |
| `name` | sim | string `^[a-z0-9][a-z0-9_-]*$` | Identificador do subagent. Nomes duplicados são skipados (1º vence). |
| `description` | sim | string não-vazia | Aparece no `tool_description` do `consult_clinical_protocol` e no system prompt do subagent. |
| `url` | sim | string não-vazia | Base URL do agente A2A (sem `/.well-known/...`). |
| `prompt` | não | string | System prompt do subagent. Default usa name+description+skills do Agent Card. |
| `headers` | não | mapping[str,str] | Headers extras (auth etc.). `${VAR}` é expandido a partir do ambiente; var faltando faz o spec inteiro ser skipado. |

## Comportamento de erro

| Situação | Resultado |
|---|---|
| Pasta `a2a/` inexistente | log INFO, lista vazia |
| YAML malformado / campo faltando | skip+log WARNING |
| `${VAR}` não definida em `headers` | skip+log WARNING |
| Nome duplicado | skip+log WARNING (1º vence) |
| Agente remoto unreachable no startup | skip+log WARNING (agent sobe sem este subagent) |
| Falha em runtime no `send_message` | tool retorna `[error] Type: msg` (orquestrador vê texto, não crasha) |

## Exemplo

Veja [`whitebook.yml`](./whitebook.yml).
```

- [ ] **Step 3: Update `.env.example`**

Append to `apps/afya-assist-agent/.env.example`:

```bash
# Diretório dos YAMLs declarando agentes A2A externos (default: ./a2a)
A2A_DIR=./a2a

# Timeout em segundos para chamadas A2A (Agent Card fetch + message/send)
A2A_REQUEST_TIMEOUT_S=120
```

- [ ] **Step 4: Update `README.md`**

In `apps/afya-assist-agent/README.md`, after the `## MCPs externos` section, insert a new section:

````markdown
## Agentes A2A externos

Além de MCPs, o agent pode delegar para outros **agentes A2A**
(protocolo Google Agent2Agent) declarados em `a2a/`. Cada YAML
habilitado vira um subagent do Deep Agent com a tool `send_message`,
conversando com o agente remoto via JSON-RPC.

Exemplo apontando para o `whitebook-agent` local:

```yaml
# a2a/whitebook.yml
enabled: true
name: whitebook
description: |
  Agente clínico com protocolos institucionais do whitebook.
url: http://127.0.0.1:4004
```

Com isso, ao subir o app você deve ver no log:

```
loaded 1 A2A subagent(s): ['whitebook']
```

E o `tool_description` do `consult_clinical_protocol` passa a listar
o whitebook entre as capacidades. Schema completo em
[`a2a/README.md`](./a2a/README.md).
````

Also extend the env-vars table with two new rows for `A2A_DIR` (default `./a2a`) and `A2A_REQUEST_TIMEOUT_S` (default `120`).

- [ ] **Step 5: Commit**

```bash
git add apps/afya-assist-agent/a2a/whitebook.yml apps/afya-assist-agent/a2a/README.md apps/afya-assist-agent/.env.example apps/afya-assist-agent/README.md
git commit -m "docs(afya-assist-agent): document A2A endpoints config and add whitebook example"
```

---

## Task 12: End-to-end smoke test (afya ↔ whitebook over A2A)

The acceptance dance. Run both processes, hit the afya MCP from the Inspector, watch the orchestrator delegate to the whitebook subagent over A2A.

**Files:** none (manual verification — capture findings as a follow-up if anything breaks).

- [ ] **Step 1: Terminal 1 — start whitebook**

```bash
cd apps/whitebook-agent && uv run whitebook-agent
```

Expected: `whitebook-agent model=... listening on 127.0.0.1:4004 (A2A)`. Leave running.

- [ ] **Step 2: Terminal 2 — confirm Agent Card is reachable**

```bash
curl -s http://127.0.0.1:4004/.well-known/agent-card.json | jq '.name, [.skills[].id]'
```

Expected: `"whitebook-agent"`, `["consult_clinical_protocol"]`.

- [ ] **Step 3: Terminal 3 — start afya**

```bash
cd apps/afya-assist-agent && uv run afya-assist-agent
```

Expected log lines:
```
loaded N MCP subagent(s): [...]
loaded 1 A2A subagent(s): ['whitebook']
afya-assist-agent model=... listening on 127.0.0.1:4003/mcp
```

If A2A subagent count is 0, the whitebook Agent Card fetch failed — re-check Step 2 and the YAML URL.

- [ ] **Step 4: Terminal 4 — exercise via MCP Inspector**

```bash
npx @modelcontextprotocol/inspector http://127.0.0.1:4003/mcp
```

In the Inspector UI:
1. **Tools → List** — confirm `consult_clinical_protocol` is present and its description lists `whitebook` among the capabilities (`## whitebook\n...`).
2. **Tools → Call `consult_clinical_protocol`** with:
   ```json
   {"query": "Paciente 65a, creatinina 1.8, sexo M, raça preta. Calcular TFG por CKD-EPI."}
   ```
3. Watch afya logs: should see the orchestrator emit a `task` tool call to subagent `whitebook`, then a log line `A2A[whitebook] send_message query=...`, then `A2A[whitebook] send_message response=...`.
4. Watch whitebook logs: should see `consult_clinical_protocol query=...` followed by `response=...`.

Expected final result in the Inspector: the response text from whitebook (real Databricks-generated clinical content if creds are valid, or `[error] ...` if not — both are passing smoke tests for the wiring).

- [ ] **Step 5: Negative test — whitebook offline**

1. Ctrl-C the whitebook (Terminal 1).
2. Restart afya (Terminal 3). Expected: it now logs `loaded 0 A2A subagent(s): []` (or skips with WARNING). The afya process MUST stay up.
3. From the Inspector, call `consult_clinical_protocol` again. Expected: the orchestrator responds without crashing (it may explain it can't reach whitebook, or answer from general knowledge with a disclaimer).

- [ ] **Step 6: Cleanup**

Stop both processes (Ctrl-C on each terminal). If everything passed, no further commits — the implementation is complete and merged into the branch via Tasks 1-11's commits.

---

## Self-review notes

**Spec coverage:** Each section of `2026-05-21-afya-whitebook-a2a-design.md` has at least one task implementing it:

- Whitebook A2A server → Tasks 1, 3
- `build_agent_card_skill_description` → Task 2
- Env var renames + port 4004 → Task 4
- `mcp` dep drop → Task 4
- Whitebook README + .env.example → Task 4
- Whitebook smoke test → Task 5
- Shared loader helpers → Task 6
- Afya config (`a2a_dir`, `a2a_request_timeout_s`) → Task 7
- `a2a-sdk` dep on afya → Task 7
- `A2ASpec` + `load_a2a_specs` → Task 8
- `build_a2a_subagents` + send_message tool → Task 9
- Wiring in afya `server.py` → Task 10
- Example YAML + docs → Task 11
- E2E acceptance → Task 12

**Open risks called out inline:**
- Exact `a2a-sdk` import paths and event-tuple shape (Task 3 step 4, Task 9 step 4) — flagged with adjust-if-needed notes.
- `headers` propagation through `create_client` depends on SDK version (Task 9 — `_create_client` doc comment).
