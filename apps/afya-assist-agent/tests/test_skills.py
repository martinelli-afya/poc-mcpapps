from __future__ import annotations

import atexit
import shutil
from pathlib import Path

import pytest

from afya_assist_agent.skills import SkillSpec, _validate_name, load_skill_specs, materialize_skills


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


_DISABLED_BODY = """\
---
enabled: false
name: disabled
description: should be skipped silently
---

body
"""


def test_load_specs_skips_disabled(tmp_path):
    _write(tmp_path / "disabled.md", _DISABLED_BODY)

    assert load_skill_specs(tmp_path) == []


def test_load_specs_skips_missing_enabled(tmp_path, caplog):
    _write(
        tmp_path / "x.md",
        """\
---
name: x
description: sem enabled
---

body
""",
    )

    with caplog.at_level("WARNING", logger="afya_assist_agent.skills"):
        assert load_skill_specs(tmp_path) == []
    assert any("enabled" in r.message.lower() for r in caplog.records)


def test_load_specs_skips_invalid_enabled_type(tmp_path, caplog):
    _write(
        tmp_path / "x.md",
        """\
---
enabled: "true"
name: x
description: enabled is string
---

body
""",
    )

    with caplog.at_level("WARNING", logger="afya_assist_agent.skills"):
        assert load_skill_specs(tmp_path) == []
    assert any("enabled" in r.message.lower() for r in caplog.records)


def test_load_specs_skips_no_frontmatter(tmp_path, caplog):
    _write(tmp_path / "raw.md", "# só body, sem frontmatter\n")

    with caplog.at_level("WARNING", logger="afya_assist_agent.skills"):
        assert load_skill_specs(tmp_path) == []
    assert any("frontmatter" in r.message.lower() for r in caplog.records)


def test_load_specs_skips_malformed_yaml(tmp_path, caplog):
    _write(
        tmp_path / "broken.md",
        """\
---
this: is: not: valid: yaml: [
---

body
""",
    )

    with caplog.at_level("WARNING", logger="afya_assist_agent.skills"):
        assert load_skill_specs(tmp_path) == []
    assert any("malformed" in r.message.lower() for r in caplog.records)


def test_load_specs_skips_non_mapping_frontmatter(tmp_path, caplog):
    _write(
        tmp_path / "list.md",
        """\
---
- a
- b
---

body
""",
    )

    with caplog.at_level("WARNING", logger="afya_assist_agent.skills"):
        assert load_skill_specs(tmp_path) == []
    assert any("mapping" in r.message.lower() for r in caplog.records)


def test_load_specs_skips_invalid_name_regex(tmp_path, caplog):
    _write(
        tmp_path / "with-upper.md",
        """\
---
enabled: true
name: With-Upper
description: nome inválido
---

body
""",
    )

    with caplog.at_level("WARNING", logger="afya_assist_agent.skills"):
        assert load_skill_specs(tmp_path) == []
    assert any("invalid or missing" in r.message.lower() for r in caplog.records)


def test_load_specs_skips_name_filename_mismatch(tmp_path, caplog):
    _write(
        tmp_path / "filename-a.md",
        """\
---
enabled: true
name: name-b
description: nome não bate com filename
---

body
""",
    )

    with caplog.at_level("WARNING", logger="afya_assist_agent.skills"):
        assert load_skill_specs(tmp_path) == []
    assert any("match" in r.message.lower() for r in caplog.records)


def test_load_specs_skips_missing_description(tmp_path, caplog):
    _write(
        tmp_path / "no-desc.md",
        """\
---
enabled: true
name: no-desc
---

body
""",
    )

    with caplog.at_level("WARNING", logger="afya_assist_agent.skills"):
        assert load_skill_specs(tmp_path) == []
    assert any("description" in r.message.lower() for r in caplog.records)


def test_load_specs_skips_description_too_long(tmp_path, caplog):
    long_desc = "x" * 1025
    _write(
        tmp_path / "too-long.md",
        f"""\
---
enabled: true
name: too-long
description: {long_desc}
---

body
""",
    )

    with caplog.at_level("WARNING", logger="afya_assist_agent.skills"):
        assert load_skill_specs(tmp_path) == []
    assert any("exceeds" in r.message.lower() for r in caplog.records)


def test_load_specs_skips_duplicate_name(tmp_path, caplog):
    """Dois arquivos com o mesmo stem (`dup.md` e `dup.markdown`) ambos
    têm `name: dup` legal e bate com seus stems. Ordem alfabética por
    path coloca `dup.markdown` antes de `dup.md` (`.a` < `.m`), então
    `dup.markdown` é aceito e `dup.md` é pulado como duplicata."""
    body = _VALID_BODY.replace("triagem-clinica", "dup")
    _write(tmp_path / "dup.md", body)
    _write(tmp_path / "dup.markdown", body)

    with caplog.at_level("WARNING", logger="afya_assist_agent.skills"):
        specs = load_skill_specs(tmp_path)

    assert [s.name for s in specs] == ["dup"]
    assert any("duplicate" in r.message.lower() for r in caplog.records)


def test_load_specs_ignores_readme(tmp_path, caplog):
    """README.md in a skills dir is a doc file, not a skill candidate."""
    _write(tmp_path / "README.md", "# Some doc, no frontmatter\n")
    _write(tmp_path / "real.md", _VALID_BODY.replace("triagem-clinica", "real"))

    with caplog.at_level("WARNING", logger="afya_assist_agent.skills"):
        specs = load_skill_specs(tmp_path)

    assert [s.name for s in specs] == ["real"]
    # README must not have triggered any WARNING about frontmatter
    assert not any("readme" in r.message.lower() for r in caplog.records)


def test_load_specs_ignores_readme_case_insensitive(tmp_path):
    _write(tmp_path / "ReadMe.markdown", "no frontmatter\n")

    assert load_skill_specs(tmp_path) == []


def _spec(name: str, content: str | None = None) -> SkillSpec:
    default_content = (
        f"---\nenabled: true\nname: {name}\ndescription: x\n---\n\nbody for {name}\n"
    )
    return SkillSpec(
        name=name,
        description=f"description for {name}",
        raw_content=content or default_content,
        source_path=Path(f"/fake/{name}.md"),
    )


def test_materialize_skills_empty_returns_none():
    assert materialize_skills([]) is None


def test_materialize_skills_writes_one_skill_per_dir():
    spec = _spec("triagem-clinica")

    tmpdir = materialize_skills([spec])

    try:
        assert tmpdir is not None
        assert tmpdir.is_dir()
        skill_md = tmpdir / "triagem-clinica" / "SKILL.md"
        assert skill_md.is_file()
        assert skill_md.read_text(encoding="utf-8") == spec.raw_content
    finally:
        shutil.rmtree(tmpdir, ignore_errors=True)


def test_materialize_skills_writes_multiple():
    specs = [_spec("a"), _spec("b"), _spec("c")]

    tmpdir = materialize_skills(specs)

    try:
        assert tmpdir is not None
        for s in specs:
            md = tmpdir / s.name / "SKILL.md"
            assert md.is_file()
            assert md.read_text(encoding="utf-8") == s.raw_content
    finally:
        shutil.rmtree(tmpdir, ignore_errors=True)


def test_materialize_skills_registers_atexit_cleanup(monkeypatch):
    registered: list[tuple] = []

    def fake_register(func, *args, **kwargs):
        registered.append((func, args, kwargs))

    monkeypatch.setattr(atexit, "register", fake_register)

    tmpdir = materialize_skills([_spec("a")])

    try:
        assert tmpdir is not None
        # algum handler aponta para o tmpdir que criamos
        assert any(tmpdir in call[1] for call in registered)
    finally:
        shutil.rmtree(tmpdir, ignore_errors=True)
