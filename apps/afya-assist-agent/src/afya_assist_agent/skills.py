"""Load skills from flat Markdown files and materialize them for SkillsMiddleware."""
from __future__ import annotations

import logging
import re
from dataclasses import dataclass  # noqa: F401
from pathlib import Path  # noqa: F401

logger = logging.getLogger(__name__)

_NAME_RE = re.compile(r"^[a-z0-9]([a-z0-9-]*[a-z0-9])?$")
_MAX_NAME_LEN = 64


def _validate_name(name: str) -> bool:
    """Apply the Agent Skills spec constraints to `name`.

    Rules: 1–64 chars, lowercase alphanumeric and hyphens only, no leading
    or trailing hyphen, no consecutive hyphens. Matches the regex used by
    `deepagents.middleware.skills._validate_skill_name`.
    """
    if not name or len(name) > _MAX_NAME_LEN:
        return False
    if "--" in name:
        return False
    return bool(_NAME_RE.match(name))
