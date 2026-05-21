"""Load skills from flat Markdown files and materialize them for SkillsMiddleware."""
from __future__ import annotations

import atexit
import logging
import re
import shutil
import tempfile
from dataclasses import dataclass
from pathlib import Path

import yaml

logger = logging.getLogger(__name__)

_NAME_RE = re.compile(r"^[a-z0-9]([a-z0-9-]*[a-z0-9])?$")
_MAX_NAME_LEN = 64

_MD_SUFFIXES = {".md", ".markdown"}
_FRONTMATTER_RE = re.compile(r"^---\s*\n(.*?)\n---\s*\n", re.DOTALL)
# Agent Skills spec maximum for the description shown in the system prompt
_MAX_DESCRIPTION_LEN = 1024


def _validate_name(name: str) -> bool:
    """Apply the Agent Skills spec constraints to `name`.

    Rules: 1–64 chars, lowercase alphanumeric and hyphens only, no leading
    or trailing hyphen, no consecutive hyphens. Matches the regex used by
    `deepagents.middleware.skills._validate_skill_name`.
    """
    if not name or len(name) > _MAX_NAME_LEN:
        return False
    # regex permits internal hyphens; this guard enforces no consecutive ones
    if "--" in name:
        return False
    return bool(_NAME_RE.match(name))


@dataclass(frozen=True)
class SkillSpec:
    """Validada e pronta para materialização.

    `raw_content` preserva o arquivo original (frontmatter + body) byte a
    byte ao nível de string UTF-8, porque o `SkillsMiddleware` vai
    re-parsear o `SKILL.md` que escrevermos.
    """

    name: str
    description: str
    raw_content: str
    source_path: Path


def load_skill_specs(skills_dir: Path) -> list[SkillSpec]:
    """Scan + parse + validate every `*.md` / `*.markdown` under `skills_dir`.

    Returns the list of valid, enabled specs in alphabetical order by
    filename. Skip+log for every error; never raises.
    """
    if not skills_dir.exists() or not skills_dir.is_dir():
        logger.info("no skills dir at %s", skills_dir)
        return []

    paths = sorted(
        p for p in skills_dir.iterdir()
        if p.is_file()
        and p.suffix in _MD_SUFFIXES
        and p.stem.lower() != "readme"
    )

    specs: list[SkillSpec] = []
    seen_names: set[str] = set()
    for path in paths:
        spec = _parse_skill_file(path)
        if spec is None:
            continue
        if spec.name in seen_names:
            logger.warning("duplicate skill name %r in %s, skipping", spec.name, path)
            continue
        seen_names.add(spec.name)
        specs.append(spec)

    if not specs:
        logger.info("no enabled skills found at %s", skills_dir)
    return specs


def _parse_skill_file(path: Path) -> SkillSpec | None:
    """Parse + validate one Markdown file. Returns None on any error (skip+log)."""
    try:
        raw = path.read_text(encoding="utf-8")
    except OSError as e:
        logger.warning("cannot read %s: %s", path, e)
        return None

    match = _FRONTMATTER_RE.match(raw)
    if not match:
        logger.warning("no YAML frontmatter in %s, skipping", path)
        return None

    try:
        frontmatter = yaml.safe_load(match.group(1))
    except yaml.YAMLError as e:
        logger.warning("malformed YAML frontmatter in %s: %s", path, e)
        return None

    if not isinstance(frontmatter, dict):
        logger.warning("frontmatter in %s is not a mapping, skipping", path)
        return None

    enabled = frontmatter.get("enabled")
    if not isinstance(enabled, bool):
        logger.warning("`enabled` missing or not bool in %s, skipping", path)
        return None
    if not enabled:
        logger.debug("%s has enabled=false, skipping", path)
        return None

    name = frontmatter.get("name")
    if not isinstance(name, str) or not _validate_name(name):
        logger.warning("invalid or missing `name` in %s, skipping", path)
        return None

    if name != path.stem:
        logger.warning(
            "skill name %r does not match filename stem %r in %s, skipping",
            name,
            path.stem,
            path,
        )
        return None

    description = frontmatter.get("description")
    if not isinstance(description, str) or not description.strip():
        logger.warning("invalid or missing `description` in %s, skipping", path)
        return None
    if len(description) > _MAX_DESCRIPTION_LEN:
        logger.warning(
            "`description` in %s exceeds %d chars, skipping",
            path,
            _MAX_DESCRIPTION_LEN,
        )
        return None

    return SkillSpec(
        name=name,
        description=description,
        raw_content=raw,
        source_path=path,
    )


def materialize_skills(specs: list[SkillSpec]) -> Path | None:
    """Write each spec to `<tmpdir>/<name>/SKILL.md` and return the tmpdir.

    Returns None when `specs` is empty. The tmpdir is registered with
    `atexit` for cleanup at process exit. On any IO failure mid-write,
    logs ERROR, tears down whatever was created, and returns None — the
    server keeps running without skills.
    """
    if not specs:
        return None

    try:
        tmpdir_str = tempfile.mkdtemp(prefix="afya-skills-")
    except OSError as e:
        logger.error("failed to create skills tmpdir: %s", e)
        return None
    tmpdir = Path(tmpdir_str)
    atexit.register(shutil.rmtree, tmpdir, ignore_errors=True)

    try:
        for spec in specs:
            skill_dir = tmpdir / spec.name
            skill_dir.mkdir(parents=True, exist_ok=False)
            (skill_dir / "SKILL.md").write_text(
                spec.raw_content, encoding="utf-8"
            )
    except OSError as e:
        logger.error("failed to materialize skills under %s: %s", tmpdir, e)
        shutil.rmtree(tmpdir, ignore_errors=True)
        return None

    return tmpdir
