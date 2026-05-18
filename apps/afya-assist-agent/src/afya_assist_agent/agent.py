"""Build the Deep Agent that powers the `ask_agent` MCP tool."""
from __future__ import annotations

from deepagents import create_deep_agent

INSTRUCTIONS = """Você é o Afya Assist Agent, um assistente clínico em
desenvolvimento. Responda em português, de forma concisa, citando
limitações quando não tiver evidência. Esta é uma versão inicial.

Você pode ter subagents disponíveis (cada um com sua descrição). Quando
o pedido do usuário cair claramente no domínio de um subagent, delegue
a ele usando a tool `task` em vez de responder diretamente."""


def build_agent(llm, subagents: list[dict] | None = None):
    """Compose a Deep Agent on top of the provided chat model.

    `subagents` is a list of dicts in Deep Agents format
    ({name, description, system_prompt, tools}). When empty/None the
    agent runs with built-ins only (planning + virtual filesystem).
    """
    return create_deep_agent(
        model=llm,
        system_prompt=INSTRUCTIONS,
        subagents=subagents or [],
    )
