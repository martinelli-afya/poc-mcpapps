from __future__ import annotations

from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest

from afya_assist_agent.server import _ask_agent, create_mcp_server


@pytest.mark.asyncio
async def test_ask_agent_returns_last_message_content():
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

    result = await _ask_agent("olá", agent)

    assert result == "resposta final"
    agent.ainvoke.assert_awaited_once_with(
        {"messages": [{"role": "user", "content": "olá"}]}
    )


@pytest.mark.asyncio
async def test_ask_agent_returns_error_string_on_exception():
    agent = SimpleNamespace(ainvoke=AsyncMock(side_effect=RuntimeError("boom")))

    result = await _ask_agent("olá", agent)

    assert result.startswith("[error] RuntimeError")
    assert "boom" in result


@pytest.mark.asyncio
async def test_ask_agent_returns_error_when_agent_emits_no_messages():
    agent = SimpleNamespace(ainvoke=AsyncMock(return_value={"messages": []}))

    result = await _ask_agent("olá", agent)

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
    ask_agent_tool = next(t for t in tools if t.name == "ask_agent")
    assert ask_agent_tool.description == "capacidades custom aqui"


@pytest.mark.asyncio
async def test_ask_agent_query_parameter_has_description():
    """O input schema do `ask_agent` precisa explicar ao LLM upstream o
    que mandar no `query` — sem isso, o Claude Desktop tende a resumir
    ou nem rotear o prompt original."""
    agent = SimpleNamespace(ainvoke=AsyncMock(return_value={"messages": []}))

    server = create_mcp_server(agent)

    tools = await server.list_tools()
    ask_agent_tool = next(t for t in tools if t.name == "ask_agent")
    query_prop = ask_agent_tool.inputSchema["properties"]["query"]
    assert "description" in query_prop
    desc = query_prop["description"].lower()
    assert "literalmente" in desc
    assert "não resuma" in desc
