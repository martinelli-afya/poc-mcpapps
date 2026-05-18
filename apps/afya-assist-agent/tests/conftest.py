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
