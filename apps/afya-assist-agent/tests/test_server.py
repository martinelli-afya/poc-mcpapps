from __future__ import annotations

from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest

from afya_assist_agent.server import _ask_agent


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
