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

import yaml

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
