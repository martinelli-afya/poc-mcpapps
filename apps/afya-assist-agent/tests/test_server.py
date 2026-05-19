from __future__ import annotations

from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest

from afya_assist_agent.server import _invoke_agent, create_mcp_server


@pytest.mark.asyncio
async def test_invoke_agent_returns_last_message_content():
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

    result = await _invoke_agent("olá", agent)

    assert result == "resposta final"
    agent.ainvoke.assert_awaited_once_with(
        {"messages": [{"role": "user", "content": "olá"}]}
    )


@pytest.mark.asyncio
async def test_invoke_agent_returns_error_string_on_exception():
    agent = SimpleNamespace(ainvoke=AsyncMock(side_effect=RuntimeError("boom")))

    result = await _invoke_agent("olá", agent)

    assert result.startswith("[error] RuntimeError")
    assert "boom" in result


@pytest.mark.asyncio
async def test_invoke_agent_returns_error_when_agent_emits_no_messages():
    agent = SimpleNamespace(ainvoke=AsyncMock(return_value={"messages": []}))

    result = await _invoke_agent("olá", agent)

    assert result.startswith("[error] ValueError")
    assert "no messages" in result


@pytest.mark.asyncio
async def test_create_mcp_server_uses_custom_tool_description():
    agent = SimpleNamespace(ainvoke=AsyncMock(return_value={"messages": []}))

    server = create_mcp_server(
        agent,
        host="127.0.0.1",
        port=4003,
        tool_description="capacidades custom aqui",
    )

    tools = await server.list_tools()
    tool = next(t for t in tools if t.name == "consult_clinical_protocol")
    assert tool.description == "capacidades custom aqui"


@pytest.mark.asyncio
async def test_invoke_agent_logs_skill_usage(caplog):
    """Toda chamada `read_file` cujo path termina em `SKILL.md` é uma
    consulta de skill via progressive disclosure — uma linha INFO por
    chamada, com o nome da skill (= diretório pai) extraído do path."""
    msg_with_skill = SimpleNamespace(
        content="",
        tool_calls=[
            {
                "name": "read_file",
                "args": {
                    "file_path": (
                        "/tmp/afya-skills-abc/triagem-pacientes/SKILL.md"
                    ),
                },
                "id": "call_1",
            },
        ],
    )
    final_msg = SimpleNamespace(content="resposta final", tool_calls=[])
    agent = SimpleNamespace(
        ainvoke=AsyncMock(
            return_value={"messages": [msg_with_skill, final_msg]}
        )
    )

    with caplog.at_level("INFO", logger="afya_assist_agent.server"):
        result = await _invoke_agent("triagem?", agent)

    assert result == "resposta final"
    assert any(
        "used skill=triagem-pacientes" in r.message for r in caplog.records
    )


@pytest.mark.asyncio
async def test_invoke_agent_ignores_non_skill_read_file_calls(caplog):
    """Leituras de outros arquivos não devem virar log de skill."""
    msg = SimpleNamespace(
        content="",
        tool_calls=[
            {
                "name": "read_file",
                "args": {"file_path": "/tmp/somewhere/other.txt"},
                "id": "call_1",
            },
            {
                "name": "write_todos",
                "args": {"todos": []},
                "id": "call_2",
            },
        ],
    )
    final_msg = SimpleNamespace(content="ok", tool_calls=[])
    agent = SimpleNamespace(
        ainvoke=AsyncMock(return_value={"messages": [msg, final_msg]})
    )

    with caplog.at_level("INFO", logger="afya_assist_agent.server"):
        await _invoke_agent("?", agent)

    assert not any("used skill" in r.message for r in caplog.records)


@pytest.mark.asyncio
async def test_consult_clinical_protocol_query_parameter_has_description():
    """O input schema do `consult_clinical_protocol` precisa explicar ao
    LLM upstream o que mandar no `query` — sem isso, o Claude Desktop
    tende a resumir ou nem rotear o prompt original."""
    agent = SimpleNamespace(ainvoke=AsyncMock(return_value={"messages": []}))

    server = create_mcp_server(agent)

    tools = await server.list_tools()
    tool = next(t for t in tools if t.name == "consult_clinical_protocol")
    query_prop = tool.inputSchema["properties"]["query"]
    assert "description" in query_prop
    desc = query_prop["description"].lower()
    assert "literalmente" in desc
    assert "não resuma" in desc
