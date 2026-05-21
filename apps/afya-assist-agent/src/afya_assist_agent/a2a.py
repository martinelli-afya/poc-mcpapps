"""Load A2A endpoint YAML configs and build Deep Agents subagent dicts.

Mirrors `mcps.py` 1:1 in shape — same YAML schema (`enabled`, `name`,
`description`, `url`, optional `prompt`, optional `headers` with
`${ENV}` expansion), same skip+log error policy. Difference: each spec
becomes an A2A subagent whose single tool sends a message to the
remote agent via JSON-RPC `message/send`."""
from __future__ import annotations

import logging
from dataclasses import dataclass
from pathlib import Path

import httpx
import yaml
from a2a.client import ClientConfig, create_client
from a2a.helpers import new_text_message
from a2a.types import AgentCard, Role, SendMessageRequest, TaskState
from google.protobuf.json_format import Parse
from langchain_core.tools import tool as lc_tool

from afya_assist_agent._loader_utils import (
    _NAME_RE,
    _YAML_SUFFIXES,
    _expand_env,
)

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class A2ASpec:
    name: str
    description: str
    url: str
    prompt: str | None
    headers: dict[str, str]


def load_a2a_specs(a2a_dir: Path) -> list[A2ASpec]:
    """Scan + parse + validate every `*.yml` / `*.yaml` under *a2a_dir*.

    Returns the list of valid, enabled specs. Skip+log for every error;
    never raises."""
    if not a2a_dir.exists() or not a2a_dir.is_dir():
        logger.info("no A2A specs dir at %s", a2a_dir)
        return []

    paths = sorted(
        p for p in a2a_dir.iterdir()
        if p.is_file() and p.suffix in _YAML_SUFFIXES
    )

    specs: list[A2ASpec] = []
    seen_names: set[str] = set()
    for path in paths:
        spec = _parse_spec(path)
        if spec is None:
            continue
        if spec.name in seen_names:
            logger.warning("duplicate A2A name %r in %s, skipping", spec.name, path)
            continue
        seen_names.add(spec.name)
        specs.append(spec)

    if not specs:
        logger.info("no enabled A2A specs found at %s", a2a_dir)
    return specs


def _parse_spec(path: Path) -> A2ASpec | None:
    """Parse + validate one YAML. Returns None on any error (skip+log)."""
    try:
        raw = yaml.safe_load(path.read_text(encoding="utf-8"))
    except yaml.YAMLError as e:
        logger.warning("malformed YAML in %s: %s", path, e)
        return None

    if not isinstance(raw, dict):
        logger.warning("YAML root in %s is not a mapping, skipping", path)
        return None

    enabled = raw.get("enabled")
    if not isinstance(enabled, bool):
        logger.warning("`enabled` missing or not bool in %s, skipping", path)
        return None
    if not enabled:
        logger.debug("%s has enabled=false, skipping", path)
        return None

    name = raw.get("name")
    if not isinstance(name, str) or not _NAME_RE.match(name):
        logger.warning("invalid or missing `name` in %s, skipping", path)
        return None

    description = raw.get("description")
    if not isinstance(description, str) or not description.strip():
        logger.warning("invalid or missing `description` in %s, skipping", path)
        return None

    url = raw.get("url")
    if not isinstance(url, str) or not url.strip():
        logger.warning("invalid or missing `url` in %s, skipping", path)
        return None

    prompt_raw = raw.get("prompt")
    if prompt_raw is not None and not isinstance(prompt_raw, str):
        logger.warning("`prompt` in %s is not a string, skipping", path)
        return None

    headers_raw = raw.get("headers") or {}
    if not isinstance(headers_raw, dict):
        logger.warning("`headers` in %s is not a mapping, skipping", path)
        return None

    expanded_headers: dict[str, str] = {}
    for k, v in headers_raw.items():
        if not isinstance(k, str) or not isinstance(v, str):
            logger.warning(
                "header %r in %s has non-string key or value, skipping",
                k,
                path,
            )
            return None
        expanded = _expand_env(v)
        if expanded is None:
            logger.warning(
                "header %r in %s references an undefined env var, skipping",
                k,
                path,
            )
            return None
        expanded_headers[k] = expanded

    return A2ASpec(
        name=name,
        description=description,
        url=url,
        prompt=prompt_raw,
        headers=expanded_headers,
    )


async def _fetch_agent_card(url: str, headers: dict[str, str], timeout_s: int) -> AgentCard:
    """GET the Agent Card from `{url}/.well-known/agent-card.json` and
    parse it via the a2a-sdk protobuf type. Raises on network/parse
    failure — `build_a2a_subagents` catches at the boundary."""
    well_known = url.rstrip("/") + "/.well-known/agent-card.json"
    async with httpx.AsyncClient(timeout=timeout_s, headers=headers) as http:
        resp = await http.get(well_known)
        resp.raise_for_status()
        # Agent Card is published as protobuf JSON; parse with google's
        # protobuf JSON parser into an AgentCard protobuf message.
        return Parse(resp.text, AgentCard())


async def _create_client(url: str, headers: dict[str, str], timeout_s: int):
    """Thin wrapper around a2a.client.create_client so tests can patch
    it without touching the upstream API.

    Passes a custom httpx.AsyncClient through ClientConfig so the
    JSON-RPC `message/send` call uses our configured timeout (Deep
    Agent inference on the other side can take 30-60s easily; httpx's
    default is too aggressive). The custom client also carries the
    auth/headers from the YAML spec for future auth use."""
    config = ClientConfig(
        httpx_client=httpx.AsyncClient(timeout=timeout_s, headers=headers),
    )
    return await create_client(url, client_config=config)


def _default_prompt(name: str, description: str, card_skill_descs: list[str]) -> str:
    """System prompt used when the YAML doesn't carry `prompt:`."""
    skills_text = ""
    if card_skill_descs:
        skills_text = "\n\nCapacidades publicadas pelo agente remoto:\n- " + "\n- ".join(
            card_skill_descs
        )
    return (
        f'Você é o subagent "{name}". {description.strip()}{skills_text}\n\n'
        "Para falar com o agente remoto, use a tool send_message. "
        "Encaminhe a mensagem do orquestrador literalmente."
    )


async def build_a2a_subagents(
    specs: list[A2ASpec],
    *,
    request_timeout_s: int = 120,
) -> list[dict]:
    """For each spec, fetch the Agent Card (skip+log on failure) and
    return a Deep Agents subagent dict with a single send_message tool."""
    if not specs:
        return []

    subagents: list[dict] = []
    for spec in specs:
        try:
            card = await _fetch_agent_card(spec.url, spec.headers, request_timeout_s)
        except Exception as e:  # noqa: BLE001 — external boundary
            logger.warning("A2A %s unreachable: %s", spec.name, e)
            continue

        skill_descs = [f"{s.name}: {s.description}" for s in (card.skills or [])]
        prompt = spec.prompt or _default_prompt(spec.name, spec.description, skill_descs)
        send_tool = _make_send_message_tool(
            agent_name=spec.name,
            url=spec.url,
            headers=spec.headers,
            timeout_s=request_timeout_s,
        )
        subagents.append(
            {
                "name": spec.name,
                "description": spec.description.strip(),
                "system_prompt": prompt,
                "tools": [send_tool],
            }
        )
    return subagents


def _make_send_message_tool(*, agent_name: str, url: str, headers: dict[str, str], timeout_s: int):
    """Build a LangChain tool whose `.coroutine` sends one A2A message
    and returns the final text (or `[error] ...`).

    Iterates over `client.send_message(SendMessageRequest)` which yields
    `StreamResponse` protobufs (oneof: task / message / status_update /
    artifact_update). Stops when we see a terminal Task or a direct
    Message response."""

    @lc_tool("send_message")
    async def send_message(query: str) -> str:
        """Envia a mensagem ao agente remoto via A2A e retorna o texto final."""
        logger.info("A2A[%s] send_message query=%r", agent_name, query)
        try:
            client = await _create_client(url, headers, timeout_s)
        except Exception as e:  # noqa: BLE001
            logger.warning("A2A[%s] client init failed: %s", agent_name, e)
            return f"[error] {type(e).__name__}: {e}"

        try:
            # new_text_message defaults role to ROLE_AGENT; the remote
            # rejects non-USER messages, so set role explicitly.
            request = SendMessageRequest(
                message=new_text_message(text=query, role=Role.ROLE_USER)
            )
            final_text: str | None = None
            error_text: str | None = None
            async for stream_response in client.send_message(request):
                if stream_response.HasField("task"):
                    task = stream_response.task
                    state = task.status.state
                    if state == TaskState.TASK_STATE_FAILED:
                        msg_parts = (task.status.message.parts
                                     if task.status.HasField("message") else [])
                        msg_text = " ".join(
                            getattr(p, "text", "") for p in msg_parts
                        ).strip()
                        error_text = msg_text if msg_text.startswith("[error]") else (
                            f"[error] {msg_text}" if msg_text else "[error] task failed"
                        )
                        break
                    if state == TaskState.TASK_STATE_CANCELED:
                        error_text = "[error] task canceled"
                        break
                    if state == TaskState.TASK_STATE_COMPLETED:
                        for artifact in task.artifacts:
                            for p in artifact.parts:
                                text = getattr(p, "text", "")
                                if text:
                                    final_text = text
                        break
                elif stream_response.HasField("message"):
                    for p in stream_response.message.parts:
                        text = getattr(p, "text", "")
                        if text:
                            final_text = text
                    break
            result = error_text or final_text or "[error] no response from remote agent"
        except Exception as e:  # noqa: BLE001 — external boundary
            logger.warning("A2A[%s] send_message failed: %s", agent_name, e)
            result = f"[error] {type(e).__name__}: {e}"
        finally:
            close = getattr(client, "close", None)
            if close is not None:
                try:
                    close_result = close()
                    if hasattr(close_result, "__await__"):
                        await close_result
                except Exception:  # noqa: BLE001
                    pass

        logger.info("A2A[%s] send_message response=%r", agent_name, result)
        return result

    return send_message
