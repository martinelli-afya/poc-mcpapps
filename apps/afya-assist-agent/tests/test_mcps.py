from __future__ import annotations

from afya_assist_agent.mcps import _default_prompt, _expand_env


def test_expand_env_no_vars():
    assert _expand_env("plain value") == "plain value"


def test_expand_env_present(monkeypatch):
    monkeypatch.setenv("FOO", "bar")
    assert _expand_env("prefix-${FOO}-suffix") == "prefix-bar-suffix"


def test_expand_env_multiple(monkeypatch):
    monkeypatch.setenv("A", "1")
    monkeypatch.setenv("B", "2")
    assert _expand_env("${A}-${B}") == "1-2"


def test_expand_env_missing_returns_none(monkeypatch):
    monkeypatch.delenv("MISSING_VAR_FOR_TEST", raising=False)
    assert _expand_env("${MISSING_VAR_FOR_TEST}") is None


def test_expand_env_partial_missing_returns_none(monkeypatch):
    monkeypatch.setenv("PRESENT", "x")
    monkeypatch.delenv("ALSO_MISSING", raising=False)
    assert _expand_env("${PRESENT}-${ALSO_MISSING}") is None


def test_default_prompt_contains_name_and_description():
    p = _default_prompt("mcp-forms", "Faz X com Y.")
    assert "mcp-forms" in p
    assert "Faz X com Y." in p


def test_default_prompt_strips_description_whitespace():
    p = _default_prompt("mcp-x", "   linha com padding   \n\n")
    assert "linha com padding" in p
    assert "linha com padding   \n\n" not in p
