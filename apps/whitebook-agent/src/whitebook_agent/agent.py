"""Build the Deep Agent that powers the `consult_clinical_protocol` MCP tool."""
from __future__ import annotations

from pathlib import Path

from deepagents import create_deep_agent
from deepagents.backends.filesystem import FilesystemBackend

INSTRUCTIONS = """Você é o Afya Assist Agent, um assistente clínico em
desenvolvimento. Responda em português, de forma concisa, citando
limitações quando não tiver evidência. Esta é uma versão inicial.

Você pode ter subagents disponíveis (cada um com sua descrição). Quando
o pedido do usuário cair claramente no domínio de um subagent, delegue
a ele usando a tool `task` em vez de responder diretamente."""


def build_agent(
    llm,
    subagents: list[dict] | None = None,
    skills_dir: Path | None = None,
):
    """Compose a Deep Agent on top of the provided chat model.

    `subagents` is a list of dicts in Deep Agents format
    ({name, description, system_prompt, tools}). When empty/None the
    agent runs with built-ins only (planning + virtual filesystem).

    `skills_dir`, when provided, is a directory containing one
    `<name>/SKILL.md` per skill (typically a tmpdir from
    `materialize_skills`). The native `SkillsMiddleware` picks them up
    and exposes metadata via the system prompt with progressive
    disclosure.
    """
    kwargs = {
        "model": llm,
        "system_prompt": INSTRUCTIONS,
        "subagents": subagents or [],
    }
    if skills_dir is not None:
        kwargs["skills"] = [str(skills_dir)]
        kwargs["backend"] = FilesystemBackend(
            root_dir=None, virtual_mode=False
        )
    return create_deep_agent(**kwargs)
