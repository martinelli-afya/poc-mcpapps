"""Build the Deep Agent that powers the `ask_agent` MCP tool."""
from __future__ import annotations

from deepagents import create_deep_agent

INSTRUCTIONS = """Você é o Afya Assist Agent, um assistente clínico em
desenvolvimento. Responda em português, de forma concisa, citando
limitações quando não tiver evidência. Esta é uma versão inicial."""


def build_agent(llm):
    """Compose a Deep Agent on top of the provided chat model.

    No custom tools or sub-agents in this first version — Deep Agents'
    built-in planning + virtual filesystem tools are kept.
    """
    return create_deep_agent(model=llm, system_prompt=INSTRUCTIONS)
