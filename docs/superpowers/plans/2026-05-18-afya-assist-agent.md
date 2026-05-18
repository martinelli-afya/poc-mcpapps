# Afya Assist Agent Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Stand up `apps/afya-assist-agent`, a Python MCP server backed by Deep Agents (LangGraph) calling Databricks Model Serving, exposing one MCP tool `ask_agent(query)` over streamable-http on `localhost:4003/mcp`. Standalone (not yet wired into `apps/chat`).

**Architecture:** `uv`-managed Python 3.12 app with src-layout, four small modules (`config`, `llm`, `agent`, `server`) plus FastMCP entry point. `ChatOpenAI(base_url=...)` points to Databricks. Lives outside the Bun workspace; the only interface to the rest of the monorepo is the MCP endpoint.

**Tech Stack:** Python 3.12, `uv`, `mcp` (FastMCP), `deepagents`, `langchain-openai`, `python-dotenv`, `pytest` + `pytest-asyncio`, `ruff`.

**Reference spec:** `docs/superpowers/specs/2026-05-18-afya-assist-agent-design.md` (commit `3d86122`).

---

## File Structure

Files to create (all under `apps/afya-assist-agent/` unless noted):

| File | Responsibility |
|---|---|
| `pyproject.toml` | uv project metadata, deps, scripts, ruff + pytest config |
| `.python-version` | pin Python 3.12 for uv |
| `.env.example` | document required env vars |
| `README.md` | setup + smoke test |
| `src/afya_assist_agent/__init__.py` | package marker |
| `src/afya_assist_agent/__main__.py` | `python -m afya_assist_agent` entry |
| `src/afya_assist_agent/config.py` | `Settings` + `load_settings()` |
| `src/afya_assist_agent/llm.py` | `build_llm(settings)` → `ChatOpenAI` |
| `src/afya_assist_agent/agent.py` | `build_agent(llm)` → Deep Agent |
| `src/afya_assist_agent/server.py` | `_ask_agent`, `create_mcp_server`, `main` |
| `tests/conftest.py` | env-cleaning autouse fixture |
| `tests/test_config.py` | unit tests for `load_settings` |
| `tests/test_llm.py` | unit test for `build_llm` |
| `tests/test_server.py` | unit tests for `_ask_agent` |

Files to modify (repo root):

| File | Change |
|---|---|
| `.gitignore` | append Python artifact ignores |
| `README.md` | add a short note about the new Python app |

The repo root `package.json` is intentionally **not** changed (the new app is outside the Bun workspace).

---

## Task 1: Scaffold the Python project with uv

**Files:**
- Create: `apps/afya-assist-agent/pyproject.toml`
- Create: `apps/afya-assist-agent/.python-version`
- Create: `apps/afya-assist-agent/src/afya_assist_agent/__init__.py`
- Create: `apps/afya-assist-agent/.env.example`

- [ ] **Step 1: Verify uv is installed**

Run: `uv --version`
Expected: prints a version (e.g. `uv 0.4.x` or later). If not installed, install with `brew install uv` (macOS) before continuing.

- [ ] **Step 2: Create the directory tree**

Run:
```bash
mkdir -p apps/afya-assist-agent/src/afya_assist_agent apps/afya-assist-agent/tests
```
Expected: no output.

- [ ] **Step 3: Pin the Python version**

Create `apps/afya-assist-agent/.python-version`:
```
3.12
```

- [ ] **Step 4: Write pyproject.toml**

Create `apps/afya-assist-agent/pyproject.toml`:
```toml
[project]
name = "afya-assist-agent"
version = "0.1.0"
description = "MCP server backed by Deep Agents for the Afya assistant POC"
requires-python = ">=3.12,<3.13"
dependencies = [
    "mcp>=1.27.1",
    "deepagents>=0.6.1",
    "langchain-openai>=1.2.1",
    "python-dotenv>=1.2.2",
]

[project.scripts]
afya-assist-agent = "afya_assist_agent.server:main"

[dependency-groups]
dev = [
    "pytest>=8.0",
    "pytest-asyncio>=1.3.0",
    "ruff>=0.15.13",
]

[build-system]
requires = ["hatchling"]
build-backend = "hatchling.build"

[tool.hatch.build.targets.wheel]
packages = ["src/afya_assist_agent"]

[tool.ruff]
line-length = 100
target-version = "py312"

[tool.ruff.lint]
select = ["E", "F", "I", "B", "UP"]

[tool.pytest.ini_options]
asyncio_mode = "auto"
testpaths = ["tests"]
```

- [ ] **Step 5: Create the package marker**

Create `apps/afya-assist-agent/src/afya_assist_agent/__init__.py` (empty file).

Run: `touch apps/afya-assist-agent/src/afya_assist_agent/__init__.py`

- [ ] **Step 6: Create .env.example**

Create `apps/afya-assist-agent/.env.example`:
```
# Databricks Model Serving (OpenAI-compatible)
DATABRICKS_BASE_URL=https://<workspace>.cloud.databricks.com/serving-endpoints
DATABRICKS_TOKEN=dapi-...
DATABRICKS_MODEL=databricks-claude-sonnet-4

# MCP server bind (optional)
MCP_AGENT_HOST=127.0.0.1
MCP_AGENT_PORT=4003

# Logging (optional)
LOG_LEVEL=INFO
```

- [ ] **Step 7: Run `uv sync` to resolve and lock**

Run from inside the app:
```bash
cd apps/afya-assist-agent && uv sync
```
Expected: `uv` creates `.venv/` and writes `uv.lock`. The output ends with `Resolved N packages` and `Installed N packages`. If resolution fails, stop and report the conflict — do not pin lower versions blindly.

- [ ] **Step 8: Verify ruff and pytest are runnable**

Run from `apps/afya-assist-agent/`:
```bash
uv run ruff --version && uv run pytest --version
```
Expected: both print versions. Pytest may say "no tests ran" — that's fine, we just want it discoverable.

- [ ] **Step 9: Commit**

Run from repo root:
```bash
git add apps/afya-assist-agent/pyproject.toml \
        apps/afya-assist-agent/uv.lock \
        apps/afya-assist-agent/.python-version \
        apps/afya-assist-agent/.env.example \
        apps/afya-assist-agent/src/afya_assist_agent/__init__.py
git commit -m "feat(afya-assist-agent): scaffold uv project with deps"
```

---

## Task 2: Root-level housekeeping (.gitignore + README mention)

**Files:**
- Modify: `.gitignore`
- Modify: `README.md`

- [ ] **Step 1: Inspect current .gitignore**

Run from repo root: `cat .gitignore`
Take note of existing entries. The file already has one staged modification from before this work — leave that alone, append our entries at the end.

- [ ] **Step 2: Append Python ignores to .gitignore**

Append to `.gitignore` (do not overwrite existing content):
```
# Python (apps/afya-assist-agent)
__pycache__/
*.py[cod]
.venv/
*.egg-info/
.pytest_cache/
.ruff_cache/
```

- [ ] **Step 3: Verify ignore works**

Run:
```bash
touch apps/afya-assist-agent/.venv-probe && \
git check-ignore -v apps/afya-assist-agent/.venv-probe || true && \
rm apps/afya-assist-agent/.venv-probe
ls apps/afya-assist-agent/.venv >/dev/null 2>&1 && \
  git status --short apps/afya-assist-agent/.venv | grep -q . && \
  echo "FAIL: .venv shows in git status" || echo "OK: .venv ignored"
```
Expected: prints `OK: .venv ignored`.

- [ ] **Step 4: Update root README**

In `README.md`, add a row to the "Visão geral" tree block and a short paragraph noting the new app runs separately. Find the existing tree block (it lists `apps/chat`, `apps/mcp-forms`, `apps/mcp-consultations`, `apps/web`) and add right after `apps/web`:
```
apps/afya-assist-agent ← MCP App em Python (Deep Agents/LangGraph); roda fora
                         do workspace Bun, ver app/README.md
```

Then immediately below the tree block, add a one-liner:
> O app `apps/afya-assist-agent` é gerenciado com `uv` (Python) e **não** entra no `bun run dev` do root; veja [`apps/afya-assist-agent/README.md`](./apps/afya-assist-agent/README.md) para subir.

- [ ] **Step 5: Commit**

```bash
git add .gitignore README.md
git commit -m "chore(root): ignore Python artifacts + mention afya-assist-agent"
```

---

## Task 3: `conftest.py` + `config.py` (TDD)

**Files:**
- Create: `apps/afya-assist-agent/tests/__init__.py`
- Create: `apps/afya-assist-agent/tests/conftest.py`
- Create: `apps/afya-assist-agent/tests/test_config.py`
- Create: `apps/afya-assist-agent/src/afya_assist_agent/config.py`

- [ ] **Step 1: Create the tests package marker**

Run: `touch apps/afya-assist-agent/tests/__init__.py`

- [ ] **Step 2: Write conftest.py with the env-cleaning fixture**

Create `apps/afya-assist-agent/tests/conftest.py`:
```python
"""Test fixtures shared across the suite."""
from __future__ import annotations

import pytest

_ENV_VARS = (
    "DATABRICKS_BASE_URL",
    "DATABRICKS_TOKEN",
    "DATABRICKS_MODEL",
    "MCP_AGENT_HOST",
    "MCP_AGENT_PORT",
    "LOG_LEVEL",
)


@pytest.fixture(autouse=True)
def isolate_env(monkeypatch, tmp_path):
    """Run each test in a clean cwd with all app env vars unset.

    `tmp_path` ensures `load_dotenv()` cannot pick up a stray `.env`
    from the developer's workspace.
    """
    monkeypatch.chdir(tmp_path)
    for var in _ENV_VARS:
        monkeypatch.delenv(var, raising=False)
```

- [ ] **Step 3: Write the failing tests for `load_settings`**

Create `apps/afya-assist-agent/tests/test_config.py`:
```python
from __future__ import annotations

import pytest

from afya_assist_agent.config import Settings, load_settings


def _set_required(monkeypatch) -> None:
    monkeypatch.setenv("DATABRICKS_BASE_URL", "https://example.databricks.com/serving-endpoints")
    monkeypatch.setenv("DATABRICKS_TOKEN", "dapi-test-token")
    monkeypatch.setenv("DATABRICKS_MODEL", "databricks-claude-sonnet-4")


def test_load_settings_ok(monkeypatch):
    _set_required(monkeypatch)
    monkeypatch.setenv("MCP_AGENT_HOST", "0.0.0.0")
    monkeypatch.setenv("MCP_AGENT_PORT", "5050")
    monkeypatch.setenv("LOG_LEVEL", "DEBUG")

    s = load_settings()

    assert isinstance(s, Settings)
    assert s.databricks_base_url == "https://example.databricks.com/serving-endpoints"
    assert s.databricks_token == "dapi-test-token"
    assert s.model == "databricks-claude-sonnet-4"
    assert s.host == "0.0.0.0"
    assert s.port == 5050
    assert s.log_level == "DEBUG"


@pytest.mark.parametrize(
    "var",
    ["DATABRICKS_BASE_URL", "DATABRICKS_TOKEN", "DATABRICKS_MODEL"],
)
def test_load_settings_raises_when_required_missing(monkeypatch, var):
    _set_required(monkeypatch)
    monkeypatch.delenv(var)

    with pytest.raises(ValueError, match=var):
        load_settings()


def test_load_settings_defaults_when_optional_absent(monkeypatch):
    _set_required(monkeypatch)

    s = load_settings()

    assert s.host == "127.0.0.1"
    assert s.port == 4003
    assert s.log_level == "INFO"


def test_load_settings_rejects_non_integer_port(monkeypatch):
    _set_required(monkeypatch)
    monkeypatch.setenv("MCP_AGENT_PORT", "not-a-number")

    with pytest.raises(ValueError, match="MCP_AGENT_PORT"):
        load_settings()
```

- [ ] **Step 4: Run the tests to verify they fail**

Run from `apps/afya-assist-agent/`:
```bash
uv run pytest tests/test_config.py -v
```
Expected: all tests FAIL with `ModuleNotFoundError: No module named 'afya_assist_agent.config'`.

- [ ] **Step 5: Implement `config.py`**

Create `apps/afya-assist-agent/src/afya_assist_agent/config.py`:
```python
"""Environment-driven settings for the Afya Assist Agent."""
from __future__ import annotations

import os
from dataclasses import dataclass

from dotenv import load_dotenv

_REQUIRED = ("DATABRICKS_BASE_URL", "DATABRICKS_TOKEN", "DATABRICKS_MODEL")


@dataclass(frozen=True)
class Settings:
    databricks_base_url: str
    databricks_token: str
    model: str
    host: str
    port: int
    log_level: str


def load_settings() -> Settings:
    """Load settings from environment (and `.env` if present in cwd)."""
    load_dotenv()  # no-op if no .env found

    missing = [name for name in _REQUIRED if not os.environ.get(name)]
    if missing:
        raise ValueError(f"Missing required environment variable(s): {', '.join(missing)}")

    port_raw = os.environ.get("MCP_AGENT_PORT", "4003")
    try:
        port = int(port_raw)
    except ValueError as e:
        raise ValueError(f"MCP_AGENT_PORT must be an integer, got {port_raw!r}") from e

    return Settings(
        databricks_base_url=os.environ["DATABRICKS_BASE_URL"],
        databricks_token=os.environ["DATABRICKS_TOKEN"],
        model=os.environ["DATABRICKS_MODEL"],
        host=os.environ.get("MCP_AGENT_HOST", "127.0.0.1"),
        port=port,
        log_level=os.environ.get("LOG_LEVEL", "INFO"),
    )
```

- [ ] **Step 6: Run tests to verify they pass**

Run from `apps/afya-assist-agent/`:
```bash
uv run pytest tests/test_config.py -v
```
Expected: all six test cases (1 ok + 3 parametrize + 1 defaults + 1 bad-port) PASS.

- [ ] **Step 7: Run ruff**

Run from `apps/afya-assist-agent/`:
```bash
uv run ruff check src tests
```
Expected: `All checks passed!` (or fix any reported issues — they should be trivial).

- [ ] **Step 8: Commit**

```bash
git add apps/afya-assist-agent/tests/__init__.py \
        apps/afya-assist-agent/tests/conftest.py \
        apps/afya-assist-agent/tests/test_config.py \
        apps/afya-assist-agent/src/afya_assist_agent/config.py
git commit -m "feat(afya-assist-agent): add Settings and load_settings"
```

---

## Task 4: `llm.py` (TDD)

**Files:**
- Create: `apps/afya-assist-agent/tests/test_llm.py`
- Create: `apps/afya-assist-agent/src/afya_assist_agent/llm.py`

- [ ] **Step 1: Write the failing test**

Create `apps/afya-assist-agent/tests/test_llm.py`:
```python
from __future__ import annotations

from afya_assist_agent import llm as llm_module
from afya_assist_agent.config import Settings


def test_build_llm_passes_databricks_params(monkeypatch):
    captured: dict[str, object] = {}

    class FakeChatOpenAI:
        def __init__(self, **kwargs):
            captured.update(kwargs)

    monkeypatch.setattr(llm_module, "ChatOpenAI", FakeChatOpenAI)

    settings = Settings(
        databricks_base_url="https://example.databricks.com/serving-endpoints",
        databricks_token="dapi-test-token",
        model="databricks-claude-sonnet-4",
        host="127.0.0.1",
        port=4003,
        log_level="INFO",
    )

    result = llm_module.build_llm(settings)

    assert isinstance(result, FakeChatOpenAI)
    assert captured["model"] == "databricks-claude-sonnet-4"
    assert captured["base_url"] == "https://example.databricks.com/serving-endpoints"
    assert captured["api_key"] == "dapi-test-token"
    assert captured["temperature"] == 0
```

- [ ] **Step 2: Run the test to verify it fails**

Run from `apps/afya-assist-agent/`:
```bash
uv run pytest tests/test_llm.py -v
```
Expected: FAIL with `ModuleNotFoundError: No module named 'afya_assist_agent.llm'` (or `ImportError`).

- [ ] **Step 3: Implement `llm.py`**

Create `apps/afya-assist-agent/src/afya_assist_agent/llm.py`:
```python
"""Build the LangChain chat model pointed at Databricks Model Serving."""
from __future__ import annotations

from langchain_openai import ChatOpenAI

from afya_assist_agent.config import Settings


def build_llm(settings: Settings) -> ChatOpenAI:
    """Construct a `ChatOpenAI` instance targeting Databricks via OpenAI-compat API."""
    return ChatOpenAI(
        model=settings.model,
        base_url=settings.databricks_base_url,
        api_key=settings.databricks_token,
        temperature=0,
    )
```

- [ ] **Step 4: Run the test to verify it passes**

Run from `apps/afya-assist-agent/`:
```bash
uv run pytest tests/test_llm.py -v
```
Expected: PASS.

- [ ] **Step 5: Run ruff**

Run from `apps/afya-assist-agent/`:
```bash
uv run ruff check src tests
```
Expected: `All checks passed!`.

- [ ] **Step 6: Commit**

```bash
git add apps/afya-assist-agent/tests/test_llm.py \
        apps/afya-assist-agent/src/afya_assist_agent/llm.py
git commit -m "feat(afya-assist-agent): add build_llm targeting Databricks"
```

---

## Task 5: `agent.py`

**Files:**
- Create: `apps/afya-assist-agent/src/afya_assist_agent/agent.py`

No unit test (spec §7: "build_agent in si — chamada direta para create_deep_agent; teste seria tautológico"). Behavior is exercised end-to-end by the manual smoke test in Task 7.

- [ ] **Step 1: Implement `agent.py`**

Create `apps/afya-assist-agent/src/afya_assist_agent/agent.py`:
```python
"""Build the Deep Agent that powers the `ask_agent` MCP tool."""
from __future__ import annotations

from deepagents import create_deep_agent

INSTRUCTIONS = """Você é o Afya Assist Agent, um assistente clínico em
desenvolvimento. Responda em português, de forma concisa, citando
limitações quando não tiver evidência. Esta é uma versão inicial."""


def build_agent(llm):
    """Compose a Deep Agent on top of the provided chat model.

    No custom tools or sub-agents in this first version — Deep Agents'
    built-in planning + virtual filesystem tools are kept.
    """
    return create_deep_agent(model=llm, instructions=INSTRUCTIONS)
```

- [ ] **Step 2: Verify it imports without errors**

Run from `apps/afya-assist-agent/`:
```bash
uv run python -c "from afya_assist_agent.agent import build_agent; print(build_agent)"
```
Expected: prints `<function build_agent at 0x...>`. If it errors on the `deepagents` import, stop and check `uv sync` was clean.

- [ ] **Step 3: Run ruff**

Run from `apps/afya-assist-agent/`:
```bash
uv run ruff check src
```
Expected: `All checks passed!`.

- [ ] **Step 4: Commit**

```bash
git add apps/afya-assist-agent/src/afya_assist_agent/agent.py
git commit -m "feat(afya-assist-agent): add Deep Agent builder"
```

---

## Task 6: `server.py` (TDD)

**Files:**
- Create: `apps/afya-assist-agent/tests/test_server.py`
- Create: `apps/afya-assist-agent/src/afya_assist_agent/server.py`

The tool body is extracted into a private `_ask_agent(query, agent)` so it can be unit-tested without touching FastMCP. `create_mcp_server(agent)` wires it up; `main()` is the runtime entry point.

- [ ] **Step 1: Write the failing tests**

Create `apps/afya-assist-agent/tests/test_server.py`:
```python
from __future__ import annotations

from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest

from afya_assist_agent.server import _ask_agent


@pytest.mark.asyncio
async def test_ask_agent_returns_last_message_content():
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

    result = await _ask_agent("olá", agent)

    assert result == "resposta final"
    agent.ainvoke.assert_awaited_once_with(
        {"messages": [{"role": "user", "content": "olá"}]}
    )


@pytest.mark.asyncio
async def test_ask_agent_returns_error_string_on_exception():
    agent = SimpleNamespace(ainvoke=AsyncMock(side_effect=RuntimeError("boom")))

    result = await _ask_agent("olá", agent)

    assert result.startswith("[error] RuntimeError")
    assert "boom" in result
```

- [ ] **Step 2: Run the tests to verify they fail**

Run from `apps/afya-assist-agent/`:
```bash
uv run pytest tests/test_server.py -v
```
Expected: FAIL with `ModuleNotFoundError: No module named 'afya_assist_agent.server'` or `ImportError: cannot import name '_ask_agent'`.

- [ ] **Step 3: Implement `server.py`**

Create `apps/afya-assist-agent/src/afya_assist_agent/server.py`:
```python
"""FastMCP server exposing the Afya Assist Agent as a single MCP tool."""
from __future__ import annotations

import logging

from mcp.server.fastmcp import FastMCP

from afya_assist_agent.agent import build_agent
from afya_assist_agent.config import load_settings
from afya_assist_agent.llm import build_llm

logger = logging.getLogger(__name__)


async def _ask_agent(query: str, agent) -> str:
    """Invoke the Deep Agent with a single user message and return its final text.

    Errors are logged and returned as a `[error] ...` string instead of
    propagating, so a transient failure does not crash the MCP server.
    """
    try:
        result = await agent.ainvoke(
            {"messages": [{"role": "user", "content": query}]}
        )
        return result["messages"][-1].content
    except Exception as e:  # noqa: BLE001 — boundary catch by design
        logger.exception("ask_agent failed")
        return f"[error] {type(e).__name__}: {e}"


def create_mcp_server(agent) -> FastMCP:
    """Create a stateless streamable-http FastMCP exposing `ask_agent`."""
    mcp = FastMCP("afya-assist-agent", stateless_http=True, json_response=True)

    @mcp.tool()
    async def ask_agent(query: str) -> str:
        """Envia uma pergunta para o Afya Assist Agent e retorna a resposta."""
        return await _ask_agent(query, agent)

    return mcp


def main() -> None:
    """Process entry point: load settings, build agent, run streamable-http MCP."""
    settings = load_settings()
    logging.basicConfig(level=settings.log_level)
    llm = build_llm(settings)
    agent = build_agent(llm)
    mcp = create_mcp_server(agent)
    logger.info("afya-assist-agent listening on %s:%d/mcp", settings.host, settings.port)
    mcp.run(
        transport="streamable-http",
        host=settings.host,
        port=settings.port,
        streamable_http_path="/mcp",
    )
```

- [ ] **Step 4: Run the tests to verify they pass**

Run from `apps/afya-assist-agent/`:
```bash
uv run pytest tests/test_server.py -v
```
Expected: both tests PASS.

- [ ] **Step 5: Run the full suite**

Run from `apps/afya-assist-agent/`:
```bash
uv run pytest -v
```
Expected: all tests across `test_config.py`, `test_llm.py`, `test_server.py` PASS.

- [ ] **Step 6: Run ruff**

Run from `apps/afya-assist-agent/`:
```bash
uv run ruff check src tests
```
Expected: `All checks passed!`.

- [ ] **Step 7: Commit**

```bash
git add apps/afya-assist-agent/tests/test_server.py \
        apps/afya-assist-agent/src/afya_assist_agent/server.py
git commit -m "feat(afya-assist-agent): expose ask_agent via FastMCP streamable-http"
```

---

## Task 7: Entry point + README + manual smoke test

**Files:**
- Create: `apps/afya-assist-agent/src/afya_assist_agent/__main__.py`
- Create: `apps/afya-assist-agent/README.md`

- [ ] **Step 1: Create `__main__.py`**

Create `apps/afya-assist-agent/src/afya_assist_agent/__main__.py`:
```python
"""Allow `python -m afya_assist_agent`."""
from afya_assist_agent.server import main

if __name__ == "__main__":
    main()
```

- [ ] **Step 2: Verify the entry points resolve**

Run from `apps/afya-assist-agent/`:
```bash
uv run python -c "from afya_assist_agent.__main__ import main; print(main)"
```
Expected: prints `<function main at 0x...>`.

Run:
```bash
uv run afya-assist-agent --help 2>&1 | head -1 || true
```
Expected: either help text from FastMCP, or the process starts and binds — either way no `command not found`. (Press Ctrl-C if it starts listening.)

- [ ] **Step 3: Create the app README**

Create `apps/afya-assist-agent/README.md`:
```markdown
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
INFO:afya_assist_agent.server:afya-assist-agent listening on 127.0.0.1:4003/mcp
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
```

- [ ] **Step 4: Smoke test the "invalid credentials don't crash the server" path**

Run from `apps/afya-assist-agent/`:
```bash
DATABRICKS_BASE_URL=https://invalid.example.com/serving-endpoints \
DATABRICKS_TOKEN=dapi-not-real \
DATABRICKS_MODEL=databricks-claude-sonnet-4 \
uv run afya-assist-agent &
SERVER_PID=$!
sleep 3
curl -fsS -X POST http://127.0.0.1:4003/mcp \
  -H 'Content-Type: application/json' \
  -H 'Accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}' \
  | head -c 400
echo
kill $SERVER_PID 2>/dev/null || true
wait $SERVER_PID 2>/dev/null || true
```
Expected: `curl` returns a JSON-RPC response listing `ask_agent` (HTTP 200), and the server is killed cleanly. If the server does not bind within 3 seconds, increase the `sleep` and retry; if `curl` fails with connection refused, stop and inspect the server output.

- [ ] **Step 5: Final full check**

Run from `apps/afya-assist-agent/`:
```bash
uv sync && uv run pytest -v && uv run ruff check src tests
```
Expected: sync succeeds, all tests pass, ruff is clean.

- [ ] **Step 6: Commit**

```bash
git add apps/afya-assist-agent/src/afya_assist_agent/__main__.py \
        apps/afya-assist-agent/README.md
git commit -m "feat(afya-assist-agent): add __main__ and README with smoke test"
```

---

## Definition of Done (mirrors spec §11)

- [ ] `cd apps/afya-assist-agent && uv sync` succeeds.
- [ ] `uv run pytest -v` passes (10+ test cases across config/llm/server).
- [ ] `uv run ruff check src tests` is clean.
- [ ] `uv run afya-assist-agent` binds to `127.0.0.1:4003/mcp` and responds to `tools/list` with `ask_agent` in the list (see Task 7 Step 4).
- [ ] Invalid Databricks credentials produce `"[error] ..."` strings from `ask_agent`, not a crash.
- [ ] Repo-root `.gitignore` ignores Python artifacts (`__pycache__/`, `.venv/`, `*.egg-info/`, `.pytest_cache/`, `.ruff_cache/`).
- [ ] `apps/afya-assist-agent/README.md` documents setup, env vars, and the smoke test.
- [ ] Root `README.md` mentions the new app and the fact that it runs outside `bun run dev`.
