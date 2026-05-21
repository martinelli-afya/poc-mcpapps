from __future__ import annotations

from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest

from whitebook_agent import mcps as mcps_module
from whitebook_agent.mcps import (
    McpSpec,
    _default_prompt,
    _expand_env,
    build_mcp_subagents,
    build_tool_description,
    load_mcp_specs,
)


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


def _write(path: Path, body: str) -> None:
    path.write_text(body, encoding="utf-8")


def test_load_specs_empty_dir(tmp_path):
    assert load_mcp_specs(tmp_path) == []


def test_load_specs_missing_dir(tmp_path):
    assert load_mcp_specs(tmp_path / "does-not-exist") == []


def test_load_specs_valid_minimal(tmp_path):
    _write(
        tmp_path / "mcp-forms.yml",
        """\
enabled: true
name: mcp-forms
description: Formulários clínicos.
url: http://127.0.0.1:3001/mcp
""",
    )

    specs = load_mcp_specs(tmp_path)

    assert len(specs) == 1
    s = specs[0]
    assert isinstance(s, McpSpec)
    assert s.name == "mcp-forms"
    assert s.description == "Formulários clínicos."
    assert s.url == "http://127.0.0.1:3001/mcp"
    assert s.prompt is None
    assert s.headers == {}


def test_load_specs_valid_full(tmp_path, monkeypatch):
    monkeypatch.setenv("MCP_FORMS_TOKEN", "secret-123")
    _write(
        tmp_path / "mcp-forms.yaml",
        """\
enabled: true
name: mcp-forms
description: |
  Formulários clínicos e calculadoras.
prompt: |
  Você é especialista em formulários.
url: http://127.0.0.1:3001/mcp
headers:
  Authorization: Bearer ${MCP_FORMS_TOKEN}
  X-Trace: static
""",
    )

    specs = load_mcp_specs(tmp_path)

    assert len(specs) == 1
    s = specs[0]
    assert s.name == "mcp-forms"
    assert "Formulários clínicos" in s.description
    assert s.prompt is not None and "especialista" in s.prompt
    assert s.headers == {
        "Authorization": "Bearer secret-123",
        "X-Trace": "static",
    }


def test_load_specs_skips_disabled(tmp_path):
    _write(
        tmp_path / "off.yml",
        """\
enabled: false
name: off
description: desligado
url: http://127.0.0.1:9999/mcp
""",
    )

    assert load_mcp_specs(tmp_path) == []


def test_load_specs_skips_missing_enabled(tmp_path, caplog):
    _write(
        tmp_path / "no-enabled.yml",
        """\
name: x
description: y
url: http://127.0.0.1:9999/mcp
""",
    )

    with caplog.at_level("WARNING", logger="whitebook_agent.mcps"):
        assert load_mcp_specs(tmp_path) == []
    assert any("enabled" in r.message.lower() for r in caplog.records)


def test_load_specs_skips_malformed_yaml(tmp_path, caplog):
    _write(tmp_path / "broken.yml", "this: is: not: valid: yaml: [")

    with caplog.at_level("WARNING", logger="whitebook_agent.mcps"):
        assert load_mcp_specs(tmp_path) == []
    assert any("malformed" in r.message.lower() for r in caplog.records)


def test_load_specs_skips_missing_required_url(tmp_path, caplog):
    _write(
        tmp_path / "no-url.yml",
        """\
enabled: true
name: no-url
description: sem url
""",
    )

    with caplog.at_level("WARNING", logger="whitebook_agent.mcps"):
        assert load_mcp_specs(tmp_path) == []
    assert any("url" in r.message.lower() for r in caplog.records)


def test_load_specs_skips_invalid_name(tmp_path, caplog):
    _write(
        tmp_path / "bad-name.yml",
        """\
enabled: true
name: "Has Space"
description: x
url: http://127.0.0.1:9999/mcp
""",
    )

    with caplog.at_level("WARNING", logger="whitebook_agent.mcps"):
        assert load_mcp_specs(tmp_path) == []
    assert any("name" in r.message.lower() for r in caplog.records)


def test_load_specs_skips_invalid_enabled_type(tmp_path, caplog):
    _write(
        tmp_path / "bad-enabled.yml",
        """\
enabled: "true"
name: x
description: y
url: http://127.0.0.1:9999/mcp
""",
    )

    with caplog.at_level("WARNING", logger="whitebook_agent.mcps"):
        assert load_mcp_specs(tmp_path) == []


def test_load_specs_skips_when_header_env_missing(tmp_path, caplog, monkeypatch):
    monkeypatch.delenv("ABSENT_TOKEN", raising=False)
    _write(
        tmp_path / "needs-env.yml",
        """\
enabled: true
name: needs-env
description: x
url: http://127.0.0.1:9999/mcp
headers:
  Authorization: Bearer ${ABSENT_TOKEN}
""",
    )

    with caplog.at_level("WARNING", logger="whitebook_agent.mcps"):
        assert load_mcp_specs(tmp_path) == []
    assert any("env" in r.message.lower() for r in caplog.records)


def test_load_specs_skips_duplicate_name(tmp_path, caplog):
    _write(
        tmp_path / "a.yml",
        """\
enabled: true
name: dup
description: primeiro carregado
url: http://127.0.0.1:9001/mcp
""",
    )
    _write(
        tmp_path / "b.yml",
        """\
enabled: true
name: dup
description: deveria ser ignorado
url: http://127.0.0.1:9002/mcp
""",
    )

    with caplog.at_level("WARNING", logger="whitebook_agent.mcps"):
        specs = load_mcp_specs(tmp_path)

    assert [s.url for s in specs] == ["http://127.0.0.1:9001/mcp"]
    assert any("duplicate" in r.message.lower() for r in caplog.records)


def test_load_specs_skips_non_mapping_root(tmp_path, caplog):
    _write(tmp_path / "list.yml", "- not\n- a\n- mapping\n")

    with caplog.at_level("WARNING", logger="whitebook_agent.mcps"):
        assert load_mcp_specs(tmp_path) == []
    assert any("mapping" in r.message.lower() for r in caplog.records)


def _spec(name="mcp-x", *, prompt=None, url="http://127.0.0.1:9001/mcp") -> McpSpec:
    return McpSpec(
        name=name,
        description=f"descrição de {name}",
        url=url,
        prompt=prompt,
        headers={},
    )


def _client_factory(responses: dict[str, list]):
    """Return a fresh client class whose get_tools is backed by *responses*."""

    class _Client:
        def __init__(self, connections):
            self.connections = connections

        async def get_tools(self, server_name):
            return responses[server_name]

    return _Client


@pytest.mark.asyncio
async def test_build_subagents_returns_dicts(monkeypatch):
    fake_tool = SimpleNamespace(name="some_tool")
    monkeypatch.setattr(
        mcps_module, "MultiServerMCPClient", _client_factory({"mcp-a": [fake_tool]})
    )

    result = await build_mcp_subagents([_spec("mcp-a")])

    assert len(result) == 1
    sub = result[0]
    assert sub["name"] == "mcp-a"
    assert sub["description"] == "descrição de mcp-a"
    assert sub["tools"] == [fake_tool]
    assert "mcp-a" in sub["system_prompt"]  # default prompt usado


@pytest.mark.asyncio
async def test_build_subagents_uses_custom_prompt(monkeypatch):
    fake_tool = SimpleNamespace(name="t")
    monkeypatch.setattr(
        mcps_module, "MultiServerMCPClient", _client_factory({"mcp-a": [fake_tool]})
    )

    result = await build_mcp_subagents([_spec("mcp-a", prompt="prompt customizado")])

    assert result[0]["system_prompt"] == "prompt customizado"


@pytest.mark.asyncio
async def test_build_subagents_skips_unreachable(monkeypatch, caplog):
    class _BoomClient:
        def __init__(self, connections):
            pass

        async def get_tools(self, server_name):
            raise RuntimeError("connection refused")

    monkeypatch.setattr(mcps_module, "MultiServerMCPClient", _BoomClient)

    with caplog.at_level("WARNING", logger="whitebook_agent.mcps"):
        result = await build_mcp_subagents([_spec("mcp-a")])

    assert result == []
    assert any("unreachable" in r.message.lower() for r in caplog.records)


@pytest.mark.asyncio
async def test_build_subagents_skips_empty_tools(monkeypatch, caplog):
    monkeypatch.setattr(mcps_module, "MultiServerMCPClient", _client_factory({"mcp-a": []}))

    with caplog.at_level("WARNING", logger="whitebook_agent.mcps"):
        result = await build_mcp_subagents([_spec("mcp-a")])

    assert result == []
    assert any("no tools" in r.message.lower() for r in caplog.records)


@pytest.mark.asyncio
async def test_build_subagents_returns_empty_for_no_specs(monkeypatch):
    monkeypatch.setattr(
        mcps_module,
        "MultiServerMCPClient",
        AsyncMock(side_effect=AssertionError("client should not be built")),
    )

    assert await build_mcp_subagents([]) == []


@pytest.mark.asyncio
async def test_build_subagents_passes_connections(monkeypatch):
    captured: dict[str, object] = {}
    fake_tool = SimpleNamespace(name="t")

    class _Inspect:
        def __init__(self, connections):
            captured["connections"] = connections

        async def get_tools(self, server_name):
            return [fake_tool]

    monkeypatch.setattr(mcps_module, "MultiServerMCPClient", _Inspect)

    spec = McpSpec(
        name="mcp-a",
        description="d",
        url="http://x/mcp",
        prompt=None,
        headers={"Authorization": "Bearer Z"},
    )
    await build_mcp_subagents([spec])

    assert captured["connections"] == {
        "mcp-a": {
            "transport": "streamable_http",
            "url": "http://x/mcp",
            "headers": {"Authorization": "Bearer Z"},
        }
    }


_BASE_DESC = "Envia uma pergunta para o Afya Assist Agent."


def test_build_description_empty_returns_static():
    assert build_tool_description([]) == _BASE_DESC


def test_build_description_one_subagent():
    sub = {"name": "mcp-forms", "description": "Formulários clínicos."}
    out = build_tool_description([sub])

    # header precisa ser imperativo e enquadrar a tool como autoritativa,
    # não como "serviço externo opcional" (vide raciocínio do Claude
    # Desktop quando o header era descritivo).
    assert out.startswith("TOOL OBRIGATÓRIA")
    assert "fonte autoritativa" in out
    assert "Capacidades disponíveis:" in out
    assert "## mcp-forms" in out
    assert "Formulários clínicos." in out


def test_build_description_multiple_preserves_order():
    subs = [
        {"name": "mcp-forms", "description": "Formulários."},
        {"name": "mcp-consultations", "description": "Consultas."},
    ]
    out = build_tool_description(subs)

    pos_forms = out.index("## mcp-forms")
    pos_cons = out.index("## mcp-consultations")
    assert pos_forms < pos_cons


def test_build_description_strips_trailing_whitespace():
    sub = {"name": "x", "description": "  com padding   \n\n"}
    out = build_tool_description([sub])

    assert "## x" in out
    assert "com padding" in out
    assert "padding   \n\n" not in out  # foi strip-ado


def test_build_description_empty_both_returns_static():
    assert build_tool_description([], skill_specs=[]) == _BASE_DESC
    assert build_tool_description([], skill_specs=None) == _BASE_DESC


def test_build_description_skills_only():
    skill = SimpleNamespace(name="triagem", description="Quando triar um paciente.")
    out = build_tool_description([], skill_specs=[skill])

    assert "Capacidades disponíveis:" in out
    assert "## triagem" in out
    assert "Quando triar um paciente." in out


def test_build_description_subagents_and_skills_combined():
    sub = {"name": "mcp-forms", "description": "Formulários."}
    skill = SimpleNamespace(name="triagem", description="Triagem.")
    out = build_tool_description([sub], skill_specs=[skill])

    # subagents primeiro, skills depois — preservar a ordem é o contrato
    pos_sub = out.index("## mcp-forms")
    pos_skill = out.index("## triagem")
    assert pos_sub < pos_skill


def test_build_description_skill_strips_trailing_whitespace():
    skill = SimpleNamespace(name="x", description="  padding skill   \n\n")
    out = build_tool_description([], skill_specs=[skill])

    assert "## x" in out
    assert "padding skill" in out
    assert "skill   \n\n" not in out


def test_build_agent_card_skill_description_empty_returns_base():
    from whitebook_agent.mcps import (
        BASE_TOOL_DESCRIPTION,
        build_agent_card_skill_description,
    )

    assert build_agent_card_skill_description([], skill_specs=None) == BASE_TOOL_DESCRIPTION


def test_build_agent_card_skill_description_lists_subagents_and_skills():
    from types import SimpleNamespace

    from whitebook_agent.mcps import build_agent_card_skill_description

    subagents = [
        {"name": "mcp-forms", "description": "Faz cálculos clínicos."},
        {"name": "mcp-consultations", "description": "Lista consultas."},
    ]
    skills = [SimpleNamespace(name="triagem", description="Organiza sintomas.")]

    out = build_agent_card_skill_description(subagents, skill_specs=skills)

    assert "## mcp-forms\nFaz cálculos clínicos." in out
    assert "## mcp-consultations\nLista consultas." in out
    assert "## triagem\nOrganiza sintomas." in out
    # Must NOT contain the orchestrator-bait header from build_tool_description
    assert "TOOL OBRIGATÓRIA" not in out
