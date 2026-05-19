from __future__ import annotations

from pathlib import Path

import pytest

from afya_assist_agent.skills import SkillSpec, _validate_name, load_skill_specs


@pytest.mark.parametrize(
    "name",
    [
        "x",
        "triagem-clinica",
        "abc123",
        "a1-b2-c3",
        "a" * 64,
    ],
)
def test_validate_name_accepts_valid(name):
    assert _validate_name(name) is True


@pytest.mark.parametrize(
    "name",
    [
        "",
        "-leading",
        "trailing-",
        "double--hyphen",
        "Upper",
        "with space",
        "with_underscore",
        "with.dot",
        "a" * 65,
    ],
)
def test_validate_name_rejects_invalid(name):
    assert _validate_name(name) is False


def _write(path: Path, body: str) -> None:
    path.write_text(body, encoding="utf-8")


_VALID_BODY = """\
---
enabled: true
name: triagem-clinica
description: |
  Quando o usuário descreve sintomas, organize por sistema.
---

# Triagem clínica

## Quando usar
- Sintomas múltiplos.
"""


def test_load_specs_valid_minimal(tmp_path):
    _write(tmp_path / "triagem-clinica.md", _VALID_BODY)

    specs = load_skill_specs(tmp_path)

    assert len(specs) == 1
    s = specs[0]
    assert isinstance(s, SkillSpec)
    assert s.name == "triagem-clinica"
    assert "Quando o usuário descreve sintomas" in s.description
    assert s.raw_content == _VALID_BODY
    assert s.source_path == tmp_path / "triagem-clinica.md"


def test_load_specs_empty_dir(tmp_path):
    assert load_skill_specs(tmp_path) == []


def test_load_specs_missing_dir(tmp_path):
    assert load_skill_specs(tmp_path / "does-not-exist") == []


def test_load_specs_sorts_alphabetically(tmp_path):
    _write(tmp_path / "zeta.md", _VALID_BODY.replace("triagem-clinica", "zeta"))
    _write(tmp_path / "alpha.md", _VALID_BODY.replace("triagem-clinica", "alpha"))

    specs = load_skill_specs(tmp_path)

    assert [s.name for s in specs] == ["alpha", "zeta"]
