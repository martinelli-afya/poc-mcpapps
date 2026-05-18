from __future__ import annotations

from afya_assist_agent import agent as agent_module
from afya_assist_agent.agent import build_agent


def test_build_agent_default_no_subagents(monkeypatch):
    captured: dict[str, object] = {}

    def fake_create(**kwargs):
        captured.update(kwargs)
        return "AGENT"

    monkeypatch.setattr(agent_module, "create_deep_agent", fake_create)

    result = build_agent(llm="LLM")

    assert result == "AGENT"
    assert captured["model"] == "LLM"
    assert captured["subagents"] == []
    assert "Afya Assist Agent" in captured["system_prompt"]


def test_build_agent_passes_subagents(monkeypatch):
    captured: dict[str, object] = {}

    def fake_create(**kwargs):
        captured.update(kwargs)
        return "AGENT"

    monkeypatch.setattr(agent_module, "create_deep_agent", fake_create)

    subs = [{"name": "mcp-x", "description": "d", "system_prompt": "p", "tools": []}]
    build_agent(llm="LLM", subagents=subs)

    assert captured["subagents"] == subs
