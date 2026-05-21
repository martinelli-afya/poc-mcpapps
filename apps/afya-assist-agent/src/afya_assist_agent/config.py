"""Environment-driven settings for the Afya Assist Agent."""
from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

from dotenv import load_dotenv

_REQUIRED = ("DATABRICKS_BASE_URL", "DATABRICKS_TOKEN", "DATABRICKS_MODEL")

# Pinned to the app's own directory so running `uv run afya-assist-agent`
# from anywhere in the monorepo doesn't accidentally pick up an unrelated
# `.env` farther up the tree.
_APP_ROOT = Path(__file__).resolve().parents[2]
_APP_ENV_FILE = _APP_ROOT / ".env"
_DEFAULT_MCPS_DIR = _APP_ROOT / "mcps"
_DEFAULT_SKILLS_DIR = _APP_ROOT / "skills"
_DEFAULT_A2A_DIR = _APP_ROOT / "a2a"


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


def load_settings() -> Settings:
    """Load settings from environment (and the app's `.env` if present)."""
    load_dotenv(_APP_ENV_FILE)  # no-op if file doesn't exist

    missing = [name for name in _REQUIRED if not os.environ.get(name)]
    if missing:
        raise ValueError(f"Missing required environment variable(s): {', '.join(missing)}")

    port_raw = os.environ.get("MCP_AGENT_PORT", "4003")
    try:
        port = int(port_raw)
    except ValueError as e:
        raise ValueError(f"MCP_AGENT_PORT must be an integer, got {port_raw!r}") from e

    mcps_dir_raw = os.environ.get("MCPS_DIR")
    mcps_dir = Path(mcps_dir_raw) if mcps_dir_raw else _DEFAULT_MCPS_DIR

    skills_dir_raw = os.environ.get("SKILLS_DIR")
    skills_dir = Path(skills_dir_raw) if skills_dir_raw else _DEFAULT_SKILLS_DIR

    a2a_dir_raw = os.environ.get("A2A_DIR")
    a2a_dir = Path(a2a_dir_raw) if a2a_dir_raw else _DEFAULT_A2A_DIR

    timeout_raw = os.environ.get("A2A_REQUEST_TIMEOUT_S", "120")
    try:
        a2a_request_timeout_s = int(timeout_raw)
    except ValueError as e:
        raise ValueError(
            f"A2A_REQUEST_TIMEOUT_S must be an integer, got {timeout_raw!r}"
        ) from e

    return Settings(
        databricks_base_url=os.environ["DATABRICKS_BASE_URL"],
        databricks_token=os.environ["DATABRICKS_TOKEN"],
        model=os.environ["DATABRICKS_MODEL"],
        host=os.environ.get("MCP_AGENT_HOST", "127.0.0.1"),
        port=port,
        log_level=os.environ.get("LOG_LEVEL", "INFO"),
        mcps_dir=mcps_dir,
        skills_dir=skills_dir,
        a2a_dir=a2a_dir,
        a2a_request_timeout_s=a2a_request_timeout_s,
    )
