from __future__ import annotations

from pathlib import Path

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


def test_build_agent_without_skills_dir_omits_skills_and_backend(monkeypatch):
    captured: dict[str, object] = {}

    def fake_create(**kwargs):
        captured.update(kwargs)
        return "AGENT"

    monkeypatch.setattr(agent_module, "create_deep_agent", fake_create)

    build_agent(llm="LLM")

    assert "skills" not in captured
    assert "backend" not in captured


def test_build_agent_with_skills_dir_passes_skills_and_backend(monkeypatch):
    captured: dict[str, object] = {}

    def fake_create(**kwargs):
        captured.update(kwargs)
        return "AGENT"

    captured_backend_args: dict[str, object] = {}

    class FakeBackend:
        def __init__(self, **kwargs):
            captured_backend_args.update(kwargs)

    monkeypatch.setattr(agent_module, "create_deep_agent", fake_create)
    monkeypatch.setattr(agent_module, "FilesystemBackend", FakeBackend)

    build_agent(llm="LLM", skills_dir=Path("/tmp/some-skills"))

    assert captured["skills"] == ["/tmp/some-skills"]
    assert isinstance(captured["backend"], FakeBackend)
    assert captured_backend_args == {"root_dir": None, "virtual_mode": False}


def test_build_agent_with_none_skills_dir_omits_skills(monkeypatch):
    captured: dict[str, object] = {}

    def fake_create(**kwargs):
        captured.update(kwargs)
        return "AGENT"

    monkeypatch.setattr(agent_module, "create_deep_agent", fake_create)

    build_agent(llm="LLM", skills_dir=None)

    assert "skills" not in captured
    assert "backend" not in captured
