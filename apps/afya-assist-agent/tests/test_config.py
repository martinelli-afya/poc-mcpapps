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


def test_load_settings_default_mcps_dir(monkeypatch):
    _set_required(monkeypatch)

    s = load_settings()

    # default aponta para <app_root>/mcps; basta verificar o final do path
    assert s.mcps_dir.name == "mcps"
    assert s.mcps_dir.is_absolute()


def test_load_settings_mcps_dir_override(monkeypatch, tmp_path):
    _set_required(monkeypatch)
    custom = tmp_path / "custom-mcps"
    monkeypatch.setenv("MCPS_DIR", str(custom))

    s = load_settings()

    assert s.mcps_dir == custom


def test_load_settings_default_skills_dir(monkeypatch):
    _set_required(monkeypatch)

    s = load_settings()

    # default aponta para <app_root>/skills
    assert s.skills_dir.name == "skills"
    assert s.skills_dir.is_absolute()


def test_load_settings_skills_dir_override(monkeypatch, tmp_path):
    _set_required(monkeypatch)
    custom = tmp_path / "custom-skills"
    monkeypatch.setenv("SKILLS_DIR", str(custom))

    s = load_settings()

    assert s.skills_dir == custom
