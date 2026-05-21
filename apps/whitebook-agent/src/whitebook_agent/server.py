"""A2A server exposing the Whitebook Deep Agent.

Publishes (v1.0+ a2a-sdk shape):
- GET  /.well-known/agent-card.json   — Agent Card (capabilities discovery)
- POST /                              — JSON-RPC: message/send, tasks/get, ...

The Deep Agent itself (LangGraph, Databricks LLM, internal MCPs/skills)
is unchanged — only the outermost transport differs.
"""
from __future__ import annotations

import asyncio
import logging
from pathlib import PurePosixPath

import uvicorn
from a2a.helpers import new_task_from_user_message, new_text_artifact, new_text_message
from a2a.server.agent_execution import AgentExecutor, RequestContext
from a2a.server.events import EventQueue
from a2a.server.request_handlers import DefaultRequestHandler
from a2a.server.routes import create_agent_card_routes, create_jsonrpc_routes
from a2a.server.tasks import InMemoryTaskStore, TaskUpdater
from a2a.types import (
    AgentCapabilities,
    AgentCard,
    AgentInterface,
    AgentSkill,
)
from starlette.applications import Starlette

from whitebook_agent.agent import build_agent
from whitebook_agent.config import load_settings
from whitebook_agent.llm import build_llm
from whitebook_agent.mcps import (
    build_agent_card_skill_description,
    build_mcp_subagents,
    load_mcp_specs,
)
from whitebook_agent.skills import load_skill_specs, materialize_skills

logger = logging.getLogger(__name__)


class WhitebookExecutor(AgentExecutor):
    """Bridges A2A protocol calls into the Deep Agent.

    For each `message/send`, drives a Task lifecycle via `TaskUpdater`:
    start_work → add_artifact(parts from `new_text_artifact`) → complete.
    On any error, marks the Task `failed` with a Message containing
    `[error] Type: msg`. Note v1.0+ SDK uses `failed` (past tense), not
    `fail`."""

    def __init__(self, agent) -> None:
        self._agent = agent

    async def execute(self, context: RequestContext, event_queue: EventQueue) -> None:
        query = context.get_user_input()
        logger.info("consult_clinical_protocol query=%r", query)
        # The a2a-sdk requires the agent to enqueue a Task event BEFORE
        # any TaskStatusUpdateEvent (which TaskUpdater.start_work emits).
        # For continuations, the framework populates context.current_task;
        # for new requests, we construct a fresh Task from the incoming
        # user message and enqueue it ourselves.
        task = context.current_task
        if task is None:
            task = new_task_from_user_message(context.message)
        await event_queue.enqueue_event(task)
        updater = TaskUpdater(event_queue, task.id, task.context_id)
        await updater.start_work()
        try:
            result = await self._agent.ainvoke(
                {"messages": [{"role": "user", "content": query}]}
            )
            messages = result.get("messages", [])
            if not messages:
                raise ValueError("agent returned no messages")
            _log_skill_usage(messages)
            final = messages[-1].content
            logger.info("consult_clinical_protocol response=%r", final)
            artifact = new_text_artifact(name="response", text=final)
            await updater.add_artifact(parts=list(artifact.parts), name="response")
            await updater.complete()
        except Exception as e:  # noqa: BLE001 — boundary catch by design
            logger.exception("consult_clinical_protocol failed")
            await updater.failed(
                message=new_text_message(text=f"[error] {type(e).__name__}: {e}")
            )

    async def cancel(self, context: RequestContext, event_queue: EventQueue) -> None:
        # No long-running work to interrupt today — Deep Agent invocations
        # complete synchronously inside `execute`. If we later add streaming,
        # this is where we'd plumb a cancellation token.
        updater = TaskUpdater(event_queue, context.task_id, context.context_id)
        await updater.cancel()


def _log_skill_usage(messages) -> None:
    """Emit one INFO log line per skill the agent consulted via
    progressive disclosure (read_file on a .../SKILL.md path)."""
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


def build_agent_card(
    *,
    host: str,
    port: int,
    subagents: list[dict],
    skill_specs,
) -> AgentCard:
    """Materialize the Agent Card (v1.0+ protobuf shape).

    In v1.0+, the agent's URL goes inside `supported_interfaces` (a list
    of `AgentInterface`), each declaring its `url`, `protocol_binding`
    and `protocol_version`. AgentCard itself has no top-level `url`."""
    description = build_agent_card_skill_description(subagents, skill_specs=skill_specs)
    return AgentCard(
        name="whitebook-agent",
        description="Agente clínico do whitebook com protocolos institucionais.",
        version="0.1.0",
        capabilities=AgentCapabilities(streaming=False),
        supported_interfaces=[
            AgentInterface(
                url=f"http://{host}:{port}/",
                protocol_binding="JSONRPC",
                protocol_version="1.0",
            )
        ],
        default_input_modes=["text/plain"],
        default_output_modes=["text/plain"],
        skills=[
            AgentSkill(
                id="consult_clinical_protocol",
                name="Consultar protocolo clínico",
                description=description,
                tags=["clinical", "protocol"],
            )
        ],
    )


def main() -> None:
    """Process entry point: load settings, build agent, run A2A server."""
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

    skill_specs = load_skill_specs(settings.skills_dir)
    skills_root = materialize_skills(skill_specs)
    if skills_root is not None:
        logger.info(
            "loaded %d skill(s): %s",
            len(skill_specs),
            [s.name for s in skill_specs],
        )
    elif skill_specs:
        logger.warning("skills materialization failed; running without skills")

    agent = build_agent(llm, subagents=subagents, skills_dir=skills_root)
    card = build_agent_card(
        host=settings.host,
        port=settings.port,
        subagents=subagents,
        skill_specs=skill_specs,
    )
    logger.info(
        "whitebook Agent Card skill description (%d chars):\n%s\n%s\n%s",
        len(card.skills[0].description),
        "-" * 72,
        card.skills[0].description,
        "-" * 72,
    )

    handler = DefaultRequestHandler(
        agent_executor=WhitebookExecutor(agent),
        task_store=InMemoryTaskStore(),
        agent_card=card,
    )
    routes = (
        create_jsonrpc_routes(handler, rpc_url="/")
        + create_agent_card_routes(card)
    )
    app = Starlette(routes=routes)

    logger.info(
        "whitebook-agent model=%s listening on %s:%d (A2A)",
        settings.model,
        settings.host,
        settings.port,
    )
    try:
        uvicorn.run(app, host=settings.host, port=settings.port)
    except KeyboardInterrupt:
        logger.info("whitebook-agent shutting down")
