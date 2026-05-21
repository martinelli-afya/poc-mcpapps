from __future__ import annotations

from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock  # noqa: F401

import pytest

from afya_assist_agent.a2a import A2ASpec, load_a2a_specs


def _write(path: Path, body: str) -> None:
    path.write_text(body, encoding="utf-8")


def test_load_specs_empty_dir(tmp_path):
    assert load_a2a_specs(tmp_path) == []


def test_load_specs_missing_dir(tmp_path):
    assert load_a2a_specs(tmp_path / "nope") == []


def test_load_specs_valid_minimal(tmp_path):
    _write(
        tmp_path / "whitebook.yml",
        """\
enabled: true
name: whitebook
description: Agente clínico do whitebook.
url: http://127.0.0.1:4004
""",
    )
    specs = load_a2a_specs(tmp_path)
    assert specs == [
        A2ASpec(
            name="whitebook",
            description="Agente clínico do whitebook.",
            url="http://127.0.0.1:4004",
            prompt=None,
            headers={},
        )
    ]


def test_load_specs_with_prompt_and_headers(tmp_path, monkeypatch):
    monkeypatch.setenv("WB_TOKEN", "tok-abc")
    _write(
        tmp_path / "whitebook.yml",
        """\
enabled: true
name: whitebook
description: x
url: http://127.0.0.1:4004
prompt: |
  Você é o subagent whitebook.
headers:
  Authorization: Bearer ${WB_TOKEN}
""",
    )
    [spec] = load_a2a_specs(tmp_path)
    assert spec.prompt.startswith("Você é o subagent whitebook.")
    assert spec.headers == {"Authorization": "Bearer tok-abc"}


def test_load_specs_skips_disabled(tmp_path):
    _write(
        tmp_path / "off.yml",
        """\
enabled: false
name: off-agent
description: x
url: http://x
""",
    )
    assert load_a2a_specs(tmp_path) == []


def test_load_specs_skips_invalid_name(tmp_path):
    _write(
        tmp_path / "bad.yml",
        """\
enabled: true
name: BadName!
description: x
url: http://x
""",
    )
    assert load_a2a_specs(tmp_path) == []


def test_load_specs_skips_missing_required_field(tmp_path):
    _write(
        tmp_path / "no-url.yml",
        """\
enabled: true
name: a
description: x
""",
    )
    assert load_a2a_specs(tmp_path) == []


def test_load_specs_skips_when_env_var_missing(tmp_path, monkeypatch):
    monkeypatch.delenv("MISSING_TOK", raising=False)
    _write(
        tmp_path / "x.yml",
        """\
enabled: true
name: x
description: x
url: http://x
headers:
  Authorization: Bearer ${MISSING_TOK}
""",
    )
    assert load_a2a_specs(tmp_path) == []


def test_load_specs_skips_duplicate_names(tmp_path):
    _write(
        tmp_path / "a.yml",
        """\
enabled: true
name: dup
description: x
url: http://x
""",
    )
    _write(
        tmp_path / "b.yml",
        """\
enabled: true
name: dup
description: y
url: http://y
""",
    )
    specs = load_a2a_specs(tmp_path)
    assert [s.name for s in specs] == ["dup"]  # only first kept


@pytest.mark.asyncio
async def test_build_subagents_returns_one_dict_per_reachable_spec(monkeypatch):
    """build_a2a_subagents fetches the Agent Card for each spec and
    returns a Deep Agents subagent dict with a send_message tool."""
    from afya_assist_agent import a2a as a2a_module

    spec = A2ASpec(
        name="whitebook",
        description="Agente clínico.",
        url="http://127.0.0.1:4004",
        prompt=None,
        headers={},
    )

    fake_card = SimpleNamespace(skills=[SimpleNamespace(id="x", name="X", description="desc x")])
    fetch_card_mock = AsyncMock(return_value=fake_card)
    monkeypatch.setattr(a2a_module, "_fetch_agent_card", fetch_card_mock)

    subagents = await a2a_module.build_a2a_subagents([spec], request_timeout_s=10)

    assert len(subagents) == 1
    sub = subagents[0]
    assert sub["name"] == "whitebook"
    assert "Agente clínico" in sub["description"]
    assert len(sub["tools"]) == 1
    tool = sub["tools"][0]
    assert tool.name == "send_message"


@pytest.mark.asyncio
async def test_build_subagents_skips_unreachable(monkeypatch, caplog):
    from afya_assist_agent import a2a as a2a_module

    spec = A2ASpec(name="x", description="d", url="http://nope", prompt=None, headers={})
    monkeypatch.setattr(
        a2a_module,
        "_fetch_agent_card",
        AsyncMock(side_effect=ConnectionError("refused")),
    )

    with caplog.at_level("WARNING", logger="afya_assist_agent.a2a"):
        subagents = await a2a_module.build_a2a_subagents([spec], request_timeout_s=10)

    assert subagents == []
    assert any("unreachable" in r.message for r in caplog.records)


@pytest.mark.asyncio
async def test_send_message_tool_returns_final_text(monkeypatch):
    """The send_message tool packages the query as a Message, calls
    client.send_message, iterates StreamResponse events, returns the
    text from the terminal Task's artifact."""
    from a2a.types import TaskState

    from afya_assist_agent import a2a as a2a_module

    spec = A2ASpec(name="wb", description="d", url="http://wb", prompt=None, headers={})

    monkeypatch.setattr(
        a2a_module,
        "_fetch_agent_card",
        AsyncMock(return_value=SimpleNamespace(skills=[])),
    )

    completed_task = SimpleNamespace(
        status=SimpleNamespace(state=TaskState.TASK_STATE_COMPLETED, message=None),
        artifacts=[
            SimpleNamespace(parts=[SimpleNamespace(text="resposta clínica")])
        ],
    )
    stream_response = SimpleNamespace(
        task=completed_task,
        HasField=lambda name: name == "task",
    )

    async def fake_send_message(request):
        yield stream_response

    fake_client = SimpleNamespace(send_message=fake_send_message, close=AsyncMock())
    monkeypatch.setattr(a2a_module, "_create_client", AsyncMock(return_value=fake_client))

    [sub] = await a2a_module.build_a2a_subagents([spec], request_timeout_s=10)
    tool = sub["tools"][0]

    result = await tool.coroutine(query="paciente com X")
    assert result == "resposta clínica"


@pytest.mark.asyncio
async def test_send_message_tool_returns_error_string_on_failed_task(monkeypatch):
    from a2a.types import TaskState

    from afya_assist_agent import a2a as a2a_module

    spec = A2ASpec(name="wb", description="d", url="http://wb", prompt=None, headers={})
    monkeypatch.setattr(
        a2a_module,
        "_fetch_agent_card",
        AsyncMock(return_value=SimpleNamespace(skills=[])),
    )

    failed_task = SimpleNamespace(
        status=SimpleNamespace(
            state=TaskState.TASK_STATE_FAILED,
            message=SimpleNamespace(
                parts=[SimpleNamespace(text="[error] RuntimeError: boom")]
            ),
            HasField=lambda name: name == "message",
        ),
        artifacts=[],
    )
    stream_response = SimpleNamespace(
        task=failed_task,
        HasField=lambda name: name == "task",
    )

    async def fake_send_message(request):
        yield stream_response

    fake_client = SimpleNamespace(send_message=fake_send_message, close=AsyncMock())
    monkeypatch.setattr(a2a_module, "_create_client", AsyncMock(return_value=fake_client))

    [sub] = await a2a_module.build_a2a_subagents([spec], request_timeout_s=10)
    result = await sub["tools"][0].coroutine(query="x")
    assert result.startswith("[error]")
    assert "boom" in result


@pytest.mark.asyncio
async def test_send_message_tool_returns_error_on_client_exception(monkeypatch):
    from afya_assist_agent import a2a as a2a_module

    spec = A2ASpec(name="wb", description="d", url="http://wb", prompt=None, headers={})
    monkeypatch.setattr(
        a2a_module,
        "_fetch_agent_card",
        AsyncMock(return_value=SimpleNamespace(skills=[])),
    )

    async def boom_send(request):
        raise ConnectionError("network down")
        yield  # unreachable; keeps this a valid async generator

    fake_client = SimpleNamespace(send_message=boom_send, close=AsyncMock())
    monkeypatch.setattr(a2a_module, "_create_client", AsyncMock(return_value=fake_client))

    [sub] = await a2a_module.build_a2a_subagents([spec], request_timeout_s=10)
    result = await sub["tools"][0].coroutine(query="x")
    assert result.startswith("[error]")
    assert "ConnectionError" in result
