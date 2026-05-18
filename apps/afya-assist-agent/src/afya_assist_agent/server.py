"""FastMCP server exposing the Afya Assist Agent as a single MCP tool."""
from __future__ import annotations

import logging

from mcp.server.fastmcp import FastMCP

from afya_assist_agent.agent import build_agent
from afya_assist_agent.config import load_settings
from afya_assist_agent.llm import build_llm

logger = logging.getLogger(__name__)


async def _ask_agent(query: str, agent) -> str:
    """Invoke the Deep Agent with a single user message and return its final text.

    Errors are logged and returned as a `[error] ...` string instead of
    propagating, so a transient failure does not crash the MCP server.
    """
    try:
        result = await agent.ainvoke(
            {"messages": [{"role": "user", "content": query}]}
        )
        messages = result.get("messages", [])
        if not messages:
            raise ValueError("agent returned no messages")
        return messages[-1].content
    except Exception as e:  # noqa: BLE001 — boundary catch by design
        logger.exception("ask_agent failed")
        return f"[error] {type(e).__name__}: {e}"


def create_mcp_server(
    agent,
    *,
    host: str = "127.0.0.1",
    port: int = 4003,
    tool_description: str = "Envia uma pergunta para o Afya Assist Agent.",
) -> FastMCP:
    """Create a stateless streamable-http FastMCP exposing `ask_agent`.

    `tool_description` is exposed as the MCP-level tool description
    visible to upstream clients in `tools/list`.
    """
    mcp = FastMCP(
        "afya-assist-agent",
        stateless_http=True,
        json_response=True,
        host=host,
        port=port,
        streamable_http_path="/mcp",
    )

    @mcp.tool(description=tool_description)
    async def ask_agent(query: str) -> str:
        return await _ask_agent(query, agent)

    return mcp


def main() -> None:
    """Process entry point: load settings, build agent, run streamable-http MCP."""
    settings = load_settings()
    logging.basicConfig(level=settings.log_level)
    llm = build_llm(settings)
    agent = build_agent(llm)
    mcp = create_mcp_server(agent, host=settings.host, port=settings.port)
    logger.info(
        "afya-assist-agent model=%s listening on %s:%d/mcp",
        settings.model,
        settings.host,
        settings.port,
    )
    mcp.run(transport="streamable-http")
