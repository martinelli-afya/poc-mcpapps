"""Load MCP server YAML configs and build Deep Agents subagent dicts."""
from __future__ import annotations

import logging
import os
import re
from dataclasses import dataclass
from pathlib import Path

import yaml
from langchain_mcp_adapters.client import MultiServerMCPClient

logger = logging.getLogger(__name__)

_ENV_VAR_RE = re.compile(r"\$\{([A-Za-z_][A-Za-z0-9_]*)\}")


def _expand_env(value: str) -> str | None:
    """Expand `${VAR}` references in *value*.

    Returns the expanded string, or ``None`` if any referenced env var
    is unset. Callers treat ``None`` as "skip this spec".
    """
    missing: list[str] = []

    def replace(match: re.Match[str]) -> str:
        var = match.group(1)
        val = os.environ.get(var)
        if val is None:
            missing.append(var)
            return ""
        return val

    result = _ENV_VAR_RE.sub(replace, value)
    if missing:
        return None
    return result


def _default_prompt(name: str, description: str) -> str:
    """System prompt usado quando o YAML do MCP não traz `prompt:`."""
    return (
        f'Você é o subagent "{name}". {description.strip()}\n\n'
        "Use as tools disponíveis para responder o pedido do orquestrador. "
        "Seja conciso e devolva o resultado pronto para ele consolidar."
    )


_NAME_RE = re.compile(r"^[a-z0-9][a-z0-9_-]*$")
_YAML_SUFFIXES = {".yml", ".yaml"}


@dataclass(frozen=True)
class McpSpec:
    """Validada e pronta para uso. `headers` já com envs expandidos."""

    name: str
    description: str
    url: str
    prompt: str | None
    headers: dict[str, str]


def load_mcp_specs(mcps_dir: Path) -> list[McpSpec]:
    """Scan + parse + validate every `*.yml` / `*.yaml` under *mcps_dir*.

    Returns the list of valid, enabled specs. Skip+log for every error;
    never raises.
    """
    if not mcps_dir.exists() or not mcps_dir.is_dir():
        logger.info("no MCP specs dir at %s", mcps_dir)
        return []

    paths = sorted(
        p for p in mcps_dir.iterdir()
        if p.is_file() and p.suffix in _YAML_SUFFIXES
    )

    specs: list[McpSpec] = []
    seen_names: set[str] = set()
    for path in paths:
        spec = _parse_spec(path)
        if spec is None:
            continue
        if spec.name in seen_names:
            logger.warning("duplicate MCP name %r in %s, skipping", spec.name, path)
            continue
        seen_names.add(spec.name)
        specs.append(spec)

    if not specs:
        logger.info("no enabled MCP specs found at %s", mcps_dir)
    return specs


def _parse_spec(path: Path) -> McpSpec | None:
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

    headers_raw = raw.get("headers")
    if headers_raw is None:
        headers_raw = {}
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

    return McpSpec(
        name=name,
        description=description,
        url=url,
        prompt=prompt_raw,
        headers=expanded_headers,
    )


async def build_mcp_subagents(specs: list[McpSpec]) -> list[dict]:
    """Connect to every spec's MCP, list its tools, and return one
    Deep Agents subagent dict per MCP that exposed at least one tool.

    Skip+log on unreachable MCPs and on MCPs that expose zero tools.
    """
    if not specs:
        return []

    connections = {
        spec.name: {
            "transport": "streamable_http",
            "url": spec.url,
            "headers": spec.headers,
        }
        for spec in specs
    }
    client = MultiServerMCPClient(connections)

    subagents: list[dict] = []
    for spec in specs:
        try:
            tools = await client.get_tools(server_name=spec.name)
        except Exception as e:  # noqa: BLE001 — external boundary
            logger.warning("MCP %s unreachable: %s", spec.name, e)
            continue
        if not tools:
            logger.warning("MCP %s exposes no tools, skipping", spec.name)
            continue
        for tool in tools:
            _attach_tool_logging(tool, spec.name)
        prompt = spec.prompt if spec.prompt else _default_prompt(spec.name, spec.description)
        subagents.append(
            {
                "name": spec.name,
                "description": spec.description.strip(),
                "system_prompt": prompt,
                "tools": tools,
            }
        )
    return subagents


def _attach_tool_logging(tool, mcp_name: str) -> None:
    """If *tool* has an async coroutine, wrap it so the request args and
    the raw response (or raised error) are logged at INFO. Mutates the
    tool in place; no-op for tools that don't expose `.coroutine`."""
    original = getattr(tool, "coroutine", None)
    if original is None:
        return
    tool_name = getattr(tool, "name", "<unnamed>")

    async def _logged(*args, **kwargs):
        logger.info(
            "MCP[%s] tool=%s request args=%r kwargs=%r",
            mcp_name,
            tool_name,
            args,
            kwargs,
        )
        try:
            result = await original(*args, **kwargs)
        except Exception as e:  # noqa: BLE001 — diagnostic boundary
            logger.warning(
                "MCP[%s] tool=%s raised %s: %s",
                mcp_name,
                tool_name,
                type(e).__name__,
                e,
            )
            raise
        logger.info("MCP[%s] tool=%s response=%r", mcp_name, tool_name, result)
        return result

    tool.coroutine = _logged


BASE_TOOL_DESCRIPTION = "Envia uma pergunta para o Afya Assist Agent."

_TOOL_HEADER = (
    "TOOL OBRIGATÓRIA para perguntas e cenários clínicos. Esta NÃO é "
    "um serviço externo opcional — é a fonte autoritativa de protocolo "
    "para os domínios listados abaixo. Sempre que o usuário fizer uma "
    "pergunta ou apresentar um caso que caia em alguma das capacidades, "
    "USE esta tool sem perguntar permissão e sem tentar responder a "
    "partir do seu próprio conhecimento clínico. Seu treinamento geral "
    "não substitui o protocolo institucional, que pode estar mais "
    "atualizado, mais específico ao contexto local, ou divergir das "
    "diretrizes que você conhece. Encaminhe a mensagem do usuário "
    "literalmente, sem resumir nem reformular. O agent escolhe "
    "internamente qual capacidade acionar e devolve a resposta final.\n\n"
    "Capacidades disponíveis:"
)


def build_tool_description(subagents: list[dict], skill_specs=None) -> str:
    """Compose the `consult_clinical_protocol` MCP tool description from
    loaded capabilities (MCP subagents + skills).

    `skill_specs` is duck-typed: any object exposing `.name` and
    `.description` works (typically a `SkillSpec` from `skills.py`).
    Kept duck-typed to avoid a cross-module dependency for what is
    really just a name/description projection.

    With no subagents and no skills, returns the static minimal
    description, matching the legacy behavior.
    """
    skill_specs = skill_specs or []
    if not subagents and not skill_specs:
        return BASE_TOOL_DESCRIPTION

    blocks = [
        f"## {sub['name']}\n{sub['description'].strip()}"
        for sub in subagents
    ]
    blocks.extend(
        f"## {s.name}\n{s.description.strip()}"
        for s in skill_specs
    )
    return _TOOL_HEADER + "\n\n" + "\n\n".join(blocks)


def build_agent_card_skill_description(subagents: list[dict], skill_specs=None) -> str:
    """Compose a NEUTRAL description of this agent's capabilities for
    publication in the A2A Agent Card.

    Unlike `build_tool_description`, this does NOT prepend the
    orchestrator-facing "TOOL OBRIGATÓRIA..." prose — that prose is the
    afya orchestrator's instruction to ITSELF on how to route, and has
    no business leaking into the whitebook Agent Card consumed by other
    agents.

    With no subagents and no skills, returns BASE_TOOL_DESCRIPTION
    (matches the legacy minimal-description behavior).
    """
    skill_specs = skill_specs or []
    if not subagents and not skill_specs:
        return BASE_TOOL_DESCRIPTION

    blocks = [
        f"## {sub['name']}\n{sub['description'].strip()}"
        for sub in subagents
    ]
    blocks.extend(
        f"## {s.name}\n{s.description.strip()}"
        for s in skill_specs
    )
    return "\n\n".join(blocks)

