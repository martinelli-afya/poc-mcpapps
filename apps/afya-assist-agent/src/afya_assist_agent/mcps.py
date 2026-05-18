"""Load MCP server YAML configs and build Deep Agents subagent dicts."""
from __future__ import annotations

import logging
import os
import re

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
