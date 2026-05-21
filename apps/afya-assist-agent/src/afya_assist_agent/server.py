"""FastMCP server exposing the Afya Assist Agent as a single MCP tool."""
from __future__ import annotations

import asyncio
import logging
from pathlib import PurePosixPath
from typing import Annotated

from mcp.server.fastmcp import FastMCP
from pydantic import Field

from afya_assist_agent.a2a import build_a2a_subagents, load_a2a_specs
from afya_assist_agent.agent import build_agent
from afya_assist_agent.config import load_settings
from afya_assist_agent.llm import build_llm
from afya_assist_agent.mcps import (
    BASE_TOOL_DESCRIPTION,
    build_mcp_subagents,
    build_tool_description,
    load_mcp_specs,
)
from afya_assist_agent.skills import load_skill_specs, materialize_skills

logger = logging.getLogger(__name__)


async def _invoke_agent(query: str, agent) -> str:
    """Invoke the Deep Agent with a single user message and return its final text.

    Errors are logged and returned as a `[error] ...` string instead of
    propagating, so a transient failure does not crash the MCP server.
    """
    logger.info("consult_clinical_protocol query=%r", query)
    try:
        result = await agent.ainvoke(
            {"messages": [{"role": "user", "content": query}]}
        )
        messages = result.get("messages", [])
        if not messages:
            raise ValueError("agent returned no messages")
        _log_skill_usage(messages)
        final = messages[-1].content
        logger.info("consult_clinical_protocol response=%r", final)
        return final
    except Exception as e:  # noqa: BLE001 — boundary catch by design
        logger.exception("consult_clinical_protocol failed")
        return f"[error] {type(e).__name__}: {e}"


def _log_skill_usage(messages) -> None:
    """Inspect the agent message history and log each skill the agent
    decided to consult via progressive disclosure.

    The `SkillsMiddleware` lists each skill at `<tmpdir>/<name>/SKILL.md`
    in the system prompt; when the agent decides to use a skill it
    invokes the `read_file` tool on that path. Every matching tool call
    becomes one INFO log line so operators can trace which skills
    fired for a given query.
    """
    for msg in messages:
        tool_calls = getattr(msg, "tool_calls", None) or []
        for call in tool_calls:
            if not isinstance(call, dict) or call.get("name") != "read_file":
                continue
            args = call.get("args") or {}
            path = args.get("file_path") or args.get("path") or ""
            if not path or PurePosixPath(path).name != "SKILL.md":
                continue
            skill_name = PurePosixPath(path).parent.name
            logger.info(
                "consult_clinical_protocol used skill=%s path=%s",
                skill_name,
                path,
            )


def create_mcp_server(
    agent,
    *,
    host: str = "127.0.0.1",
    port: int = 4003,
    tool_description: str = BASE_TOOL_DESCRIPTION,
) -> FastMCP:
    """Create a stateless streamable-http FastMCP exposing
    `consult_clinical_protocol`.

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
    async def consult_clinical_protocol(
        query: Annotated[
            str,
            Field(
                description=(
                    "A pergunta ou cenário do usuário em PT-BR, repassado "
                    "literalmente ao agente. Preserve TODO o contexto "
                    "clínico fornecido (queixa, sintomas, sinais vitais, "
                    "idade, comorbidades, duração, EVA, medicações em uso). "
                    "Não resuma, não reformule, não responda você mesmo."
                ),
            ),
        ],
    ) -> str:
        return await _invoke_agent(query, agent)

    return mcp


def main() -> None:
    """Process entry point: load settings, build agent, run streamable-http MCP."""
    settings = load_settings()
    logging.basicConfig(level=settings.log_level)
    llm = build_llm(settings)

    specs = load_mcp_specs(settings.mcps_dir)
    subagents = asyncio.run(build_mcp_subagents(specs))
    logger.info(
        "loaded %d MCP subagent(s): %s",
        len(subagents),
        [s["name"] for s in subagents],
    )

    a2a_specs = load_a2a_specs(settings.a2a_dir)
    a2a_subagents = asyncio.run(
        build_a2a_subagents(a2a_specs, request_timeout_s=settings.a2a_request_timeout_s)
    )
    logger.info(
        "loaded %d A2A subagent(s): %s",
        len(a2a_subagents),
        [s["name"] for s in a2a_subagents],
    )
    subagents = subagents + a2a_subagents  # MCP first, A2A after

    skill_specs = load_skill_specs(settings.skills_dir)
    skills_root = materialize_skills(skill_specs)
    if skills_root is not None:
        logger.info(
            "loaded %d skill(s): %s",
            len(skill_specs),
            [s.name for s in skill_specs],
        )
    elif skill_specs:
        # specs parsed but materialization failed; materialize_skills
        # already logged the ERROR with details.
        logger.warning("skills materialization failed; running without skills")
    # else: no specs at all — load_skill_specs already logged the reason.

    tool_description = build_tool_description(subagents, skill_specs=skill_specs)
    logger.info(
        "consult_clinical_protocol tool description (%d chars):\n%s\n%s\n%s",
        len(tool_description),
        "-" * 72,
        tool_description,
        "-" * 72,
    )
    agent = build_agent(llm, subagents=subagents, skills_dir=skills_root)
    mcp = create_mcp_server(
        agent,
        host=settings.host,
        port=settings.port,
        tool_description=tool_description,
    )
    logger.info(
        "afya-assist-agent model=%s listening on %s:%d/mcp",
        settings.model,
        settings.host,
        settings.port,
    )
    try:
        mcp.run(transport="streamable-http")
    except KeyboardInterrupt:
        logger.info("afya-assist-agent shutting down")
