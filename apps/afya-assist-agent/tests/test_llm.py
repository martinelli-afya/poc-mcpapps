from __future__ import annotations

from pathlib import Path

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
        mcps_dir=Path("/tmp/ignored"),
        skills_dir=Path("/tmp/ignored-skills"),
        a2a_dir=Path("/tmp/ignored-a2a"),
        a2a_request_timeout_s=120,
    )

    result = llm_module.build_llm(settings)

    assert isinstance(result, FakeChatOpenAI)
    assert captured["model"] == "databricks-claude-sonnet-4"
    assert captured["base_url"] == "https://example.databricks.com/serving-endpoints"
    assert captured["api_key"] == "dapi-test-token"
    assert captured["temperature"] == 0
