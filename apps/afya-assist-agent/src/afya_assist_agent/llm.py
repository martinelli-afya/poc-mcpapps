"""Build the LangChain chat model pointed at Databricks Model Serving."""
from __future__ import annotations

from langchain_openai import ChatOpenAI

from afya_assist_agent.config import Settings


def build_llm(settings: Settings) -> ChatOpenAI:
    """Construct a `ChatOpenAI` instance targeting Databricks via OpenAI-compat API."""
    return ChatOpenAI(
        model=settings.model,
        base_url=settings.databricks_base_url,
        api_key=settings.databricks_token,
        temperature=0,
    )
