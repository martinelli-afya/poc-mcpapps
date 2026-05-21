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
    "MCPS_DIR",
    "SKILLS_DIR",
)


@pytest.fixture(autouse=True)
def isolate_env(monkeypatch, tmp_path):
    """Run each test with all app env vars unset and dotenv pointed nowhere.

    `_APP_ENV_FILE` in `config.py` is an absolute path computed from
    `__file__`, so it would still be read even with a chdir. We override
    it to a non-existent path inside tmp_path so `load_dotenv` cannot
    re-populate variables we just cleared.
    """
    monkeypatch.setattr(
        "afya_assist_agent.config._APP_ENV_FILE", tmp_path / ".env"
    )
    for var in _ENV_VARS:
        monkeypatch.delenv(var, raising=False)
