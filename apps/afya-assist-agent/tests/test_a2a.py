from __future__ import annotations

from pathlib import Path

from afya_assist_agent.a2a import A2ASpec, load_a2a_specs


def _write(path: Path, body: str) -> None:
    path.write_text(body, encoding="utf-8")


def test_load_specs_empty_dir(tmp_path):
    assert load_a2a_specs(tmp_path) == []


def test_load_specs_missing_dir(tmp_path):
    assert load_a2a_specs(tmp_path / "nope") == []


def test_load_specs_valid_minimal(tmp_path):
    _write(
        tmp_path / "whitebook.yml",
        """\
enabled: true
name: whitebook
description: Agente clínico do whitebook.
url: http://127.0.0.1:4004
""",
    )
    specs = load_a2a_specs(tmp_path)
    assert specs == [
        A2ASpec(
            name="whitebook",
            description="Agente clínico do whitebook.",
            url="http://127.0.0.1:4004",
            prompt=None,
            headers={},
        )
    ]


def test_load_specs_with_prompt_and_headers(tmp_path, monkeypatch):
    monkeypatch.setenv("WB_TOKEN", "tok-abc")
    _write(
        tmp_path / "whitebook.yml",
        """\
enabled: true
name: whitebook
description: x
url: http://127.0.0.1:4004
prompt: |
  Você é o subagent whitebook.
headers:
  Authorization: Bearer ${WB_TOKEN}
""",
    )
    [spec] = load_a2a_specs(tmp_path)
    assert spec.prompt.startswith("Você é o subagent whitebook.")
    assert spec.headers == {"Authorization": "Bearer tok-abc"}


def test_load_specs_skips_disabled(tmp_path):
    _write(
        tmp_path / "off.yml",
        """\
enabled: false
name: off-agent
description: x
url: http://x
""",
    )
    assert load_a2a_specs(tmp_path) == []


def test_load_specs_skips_invalid_name(tmp_path):
    _write(
        tmp_path / "bad.yml",
        """\
enabled: true
name: BadName!
description: x
url: http://x
""",
    )
    assert load_a2a_specs(tmp_path) == []


def test_load_specs_skips_missing_required_field(tmp_path):
    _write(
        tmp_path / "no-url.yml",
        """\
enabled: true
name: a
description: x
""",
    )
    assert load_a2a_specs(tmp_path) == []


def test_load_specs_skips_when_env_var_missing(tmp_path, monkeypatch):
    monkeypatch.delenv("MISSING_TOK", raising=False)
    _write(
        tmp_path / "x.yml",
        """\
enabled: true
name: x
description: x
url: http://x
headers:
  Authorization: Bearer ${MISSING_TOK}
""",
    )
    assert load_a2a_specs(tmp_path) == []


def test_load_specs_skips_duplicate_names(tmp_path):
    _write(
        tmp_path / "a.yml",
        """\
enabled: true
name: dup
description: x
url: http://x
""",
    )
    _write(
        tmp_path / "b.yml",
        """\
enabled: true
name: dup
description: y
url: http://y
""",
    )
    specs = load_a2a_specs(tmp_path)
    assert [s.name for s in specs] == ["dup"]  # only first kept
