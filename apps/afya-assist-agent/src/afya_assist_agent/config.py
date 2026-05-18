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
