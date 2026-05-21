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
    # context.current_task is the existing Task (set by the framework
    # for continuations); when None, executor builds one via
    # new_task_from_user_message. We pass a pre-built stub to skip that
    # path in the test.
    ctx = SimpleNamespace(
        get_user_input=lambda: "olá",
        task_id="t1",
        context_id="c1",
        current_task=SimpleNamespace(id="t1", context_id="c1"),
        message=None,
    )
    queue = SimpleNamespace(enqueue_event=AsyncMock())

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

    # Task was enqueued before any TaskStatusUpdateEvent (a2a-sdk
    # requirement; emitting status updates without enqueuing the Task
    # first raises InvalidAgentResponseError on the framework side).
    queue.enqueue_event.assert_awaited_once_with(ctx.current_task)

    assert captured["events"] == ["start", "artifact", "complete"]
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
    ctx = SimpleNamespace(
        get_user_input=lambda: "x",
        task_id="t1",
        context_id="c1",
        current_task=SimpleNamespace(id="t1", context_id="c1"),
        message=None,
    )
    queue = SimpleNamespace(enqueue_event=AsyncMock())
    captured = {}

    class FakeUpdater:
        def __init__(self, *a, **kw): pass
        async def start_work(self): captured.setdefault("events", []).append("start")
        async def add_artifact(self, parts, name=None, **kw):
            captured.setdefault("events", []).append("artifact")
        async def complete(self): captured.setdefault("events", []).append("complete")
        async def failed(self, message=None):
            captured.setdefault("events", []).append("failed")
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
    ctx = SimpleNamespace(
        get_user_input=lambda: "x",
        task_id="t1",
        context_id="c1",
        current_task=SimpleNamespace(id="t1", context_id="c1"),
        message=None,
    )
    queue = SimpleNamespace(enqueue_event=AsyncMock())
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
