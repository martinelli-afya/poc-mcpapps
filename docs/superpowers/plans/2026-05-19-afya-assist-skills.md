# Afya Assist Agent — Skills from flat MD files — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Dar ao `apps/afya-assist-agent` a capacidade de carregar skills declaradas como arquivos `.md` flat em `apps/afya-assist-agent/skills/`. Cada `.md` habilitado é exposto ao Deep Agent via o `SkillsMiddleware` nativo do `deepagents`, com progressive disclosure (metadata no system prompt, corpo lido on-demand pelo agent via `read_file`).

**Architecture:** Novo módulo `skills.py` faz o trabalho pesado: parse do frontmatter YAML, validação (formato Agent Skills spec: regex, tamanhos, `name`↔filename), materialização dos arquivos flat em um tmpdir no shape `<tmpdir>/<name>/SKILL.md` que o `SkillsMiddleware` espera. `agent.py` ganha um `skills_dir` opcional que passa `skills=[tmpdir]` + `FilesystemBackend(root_dir=None, virtual_mode=False)` para `create_deep_agent`. `server.py:main()` orquestra `load_skill_specs → materialize_skills → build_agent`. `config.py` ganha `skills_dir`. Resiliência: skip+log em todo erro de config — app nunca cai.

**Tech Stack:** Python 3.12, `mcp` (FastMCP), `deepagents` (com `SkillsMiddleware` nativo), `langchain-openai`, `langchain-mcp-adapters`, `pyyaml` (já existente), `pytest` + `pytest-asyncio`, `ruff`. **Sem novas deps.**

**Spec:** `docs/superpowers/specs/2026-05-19-afya-assist-skills-design.md` (commit `381e8c8`).

**Branch:** já em `feat/afya-assist-agent`. Não trocar.

---

## File Structure

**Criar:**
- `apps/afya-assist-agent/src/afya_assist_agent/skills.py` — `SkillSpec`, `load_skill_specs`, `materialize_skills`, helpers privados (`_parse_skill_file`, `_validate_name`, regex). Único módulo que conhece o frontmatter, o regex Agent Skills e o layout tmpdir.
- `apps/afya-assist-agent/tests/test_skills.py` — testes unitários para `load_skill_specs` e `materialize_skills`.
- `apps/afya-assist-agent/skills/` — diretório (commitado, com README).
- `apps/afya-assist-agent/skills/README.md` — schema do frontmatter, exemplo, comportamento em erro.

**Modificar:**
- `apps/afya-assist-agent/src/afya_assist_agent/config.py` — campo `skills_dir` em `Settings`, leitura de `SKILLS_DIR` em `load_settings`.
- `apps/afya-assist-agent/src/afya_assist_agent/agent.py` — `build_agent` aceita `skills_dir: Path | None = None`; passa `skills=` e `backend=` para `create_deep_agent` somente quando há skills.
- `apps/afya-assist-agent/src/afya_assist_agent/server.py` — `main()` chama `load_skill_specs` + `materialize_skills`, passa `skills_dir` para `build_agent`, loga contagem.
- `apps/afya-assist-agent/tests/conftest.py` — adicionar `SKILLS_DIR` à tupla `_ENV_VARS`.
- `apps/afya-assist-agent/tests/test_config.py` — assertions sobre `skills_dir` (default e override).
- `apps/afya-assist-agent/tests/test_llm.py` — instância de `Settings(...)` recebe o novo campo `skills_dir`.
- `apps/afya-assist-agent/tests/test_agent.py` — testes do novo parâmetro `skills_dir=` de `build_agent`.
- `apps/afya-assist-agent/README.md` — menção a `SKILLS_DIR`, seção "Skills" abaixo de "MCPs externos".
- `apps/afya-assist-agent/.env.example` — linha opcional `# SKILLS_DIR=`.

---

## Task 1: Isolar `SKILLS_DIR` no conftest e adicionar campo em `Settings`

**Files:**
- Modify: `apps/afya-assist-agent/tests/conftest.py`
- Modify: `apps/afya-assist-agent/src/afya_assist_agent/config.py`
- Modify: `apps/afya-assist-agent/tests/test_config.py`
- Modify: `apps/afya-assist-agent/tests/test_llm.py`

- [ ] **Step 1: Adicionar `SKILLS_DIR` à tupla `_ENV_VARS` em `tests/conftest.py`**

Substitua a tupla `_ENV_VARS` por:

```python
_ENV_VARS = (
    "DATABRICKS_BASE_URL",
    "DATABRICKS_TOKEN",
    "DATABRICKS_MODEL",
    "MCP_AGENT_HOST",
    "MCP_AGENT_PORT",
    "LOG_LEVEL",
    "MCPS_DIR",
    "SKILLS_DIR",
)
```

- [ ] **Step 2: Escrever testes em `tests/test_config.py` (vão falhar)**

Anexe ao final de `tests/test_config.py`:

```python
def test_load_settings_default_skills_dir(monkeypatch):
    _set_required(monkeypatch)

    s = load_settings()

    # default aponta para <app_root>/skills
    assert s.skills_dir.name == "skills"
    assert s.skills_dir.is_absolute()


def test_load_settings_skills_dir_override(monkeypatch, tmp_path):
    _set_required(monkeypatch)
    custom = tmp_path / "custom-skills"
    monkeypatch.setenv("SKILLS_DIR", str(custom))

    s = load_settings()

    assert s.skills_dir == custom
```

- [ ] **Step 3: Rodar testes para confirmar que falham**

Run: `cd apps/afya-assist-agent && uv run pytest tests/test_config.py -v`
Expected: dois testes novos falham com `AttributeError: 'Settings' object has no attribute 'skills_dir'`.

- [ ] **Step 4: Adicionar `skills_dir` em `Settings` e `load_settings`**

Em `src/afya_assist_agent/config.py`:

(a) Logo abaixo de `_DEFAULT_MCPS_DIR = _APP_ROOT / "mcps"`, adicionar:

```python
_DEFAULT_SKILLS_DIR = _APP_ROOT / "skills"
```

(b) No `@dataclass` de `Settings`, adicionar `skills_dir: Path` como última linha:

```python
@dataclass(frozen=True)
class Settings:
    databricks_base_url: str
    databricks_token: str
    model: str
    host: str
    port: int
    log_level: str
    mcps_dir: Path
    skills_dir: Path
```

(c) Em `load_settings()`, abaixo do bloco que lê `mcps_dir`, adicionar:

```python
    skills_dir_raw = os.environ.get("SKILLS_DIR")
    skills_dir = Path(skills_dir_raw) if skills_dir_raw else _DEFAULT_SKILLS_DIR
```

(d) No `return Settings(...)`, adicionar `skills_dir=skills_dir,` como último argumento.

- [ ] **Step 5: Atualizar `tests/test_llm.py` para passar `skills_dir`**

Em `tests/test_llm.py`, o `Settings(...)` da linha ~18 precisa do novo campo. Substituir o bloco:

```python
    settings = Settings(
        databricks_base_url="https://example.databricks.com/serving-endpoints",
        databricks_token="dapi-test-token",
        model="databricks-claude-sonnet-4",
        host="127.0.0.1",
        port=4003,
        log_level="INFO",
        mcps_dir=Path("/tmp/ignored"),
        skills_dir=Path("/tmp/ignored-skills"),
    )
```

- [ ] **Step 6: Rodar suite completa**

Run: `cd apps/afya-assist-agent && uv run pytest -q && uv run ruff check src tests`
Expected: tudo verde.

- [ ] **Step 7: Commit**

```bash
git add apps/afya-assist-agent/src/afya_assist_agent/config.py \
        apps/afya-assist-agent/tests/conftest.py \
        apps/afya-assist-agent/tests/test_config.py \
        apps/afya-assist-agent/tests/test_llm.py
git commit -m "$(cat <<'EOF'
feat(afya-assist-agent): add skills_dir to Settings

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>
EOF
)"
```

---

## Task 2: `_validate_name` helper (regex Agent Skills spec)

**Files:**
- Create: `apps/afya-assist-agent/src/afya_assist_agent/skills.py`
- Create: `apps/afya-assist-agent/tests/test_skills.py`

- [ ] **Step 1: Escrever testes para `_validate_name`**

Criar `tests/test_skills.py` com:

```python
from __future__ import annotations

from pathlib import Path

import pytest

from afya_assist_agent.skills import _validate_name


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
```

- [ ] **Step 2: Rodar testes para confirmar que falham**

Run: `cd apps/afya-assist-agent && uv run pytest tests/test_skills.py -v`
Expected: ImportError porque `skills.py` não existe.

- [ ] **Step 3: Criar `src/afya_assist_agent/skills.py` com o helper**

```python
"""Load skills from flat Markdown files and materialize them for SkillsMiddleware."""
from __future__ import annotations

import logging
import re
from dataclasses import dataclass
from pathlib import Path

logger = logging.getLogger(__name__)

_NAME_RE = re.compile(r"^[a-z0-9][a-z0-9-]*$")
_MAX_NAME_LEN = 64


def _validate_name(name: str) -> bool:
    """Apply the Agent Skills spec constraints to `name`.

    Rules: 1–64 chars, lowercase alphanumeric and hyphens only, no leading
    or trailing hyphen, no consecutive hyphens. Matches the regex used by
    `deepagents.middleware.skills._validate_skill_name`.
    """
    if not name or len(name) > _MAX_NAME_LEN:
        return False
    if "--" in name:
        return False
    return bool(_NAME_RE.match(name))
```

- [ ] **Step 4: Rodar testes para confirmar que passam**

Run: `cd apps/afya-assist-agent && uv run pytest tests/test_skills.py -v`
Expected: todos os parametrize passam.

- [ ] **Step 5: Lint**

Run: `cd apps/afya-assist-agent && uv run ruff check src tests`
Expected: clean.

- [ ] **Step 6: Commit**

```bash
git add apps/afya-assist-agent/src/afya_assist_agent/skills.py \
        apps/afya-assist-agent/tests/test_skills.py
git commit -m "$(cat <<'EOF'
feat(afya-assist-agent): add _validate_name for skill specs

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>
EOF
)"
```

---

## Task 3: `load_skill_specs` happy path

**Files:**
- Modify: `apps/afya-assist-agent/src/afya_assist_agent/skills.py`
- Modify: `apps/afya-assist-agent/tests/test_skills.py`

- [ ] **Step 1: Escrever teste de happy path**

Anexe ao final de `tests/test_skills.py`:

```python
from afya_assist_agent.skills import SkillSpec, load_skill_specs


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
```

- [ ] **Step 2: Rodar testes para confirmar que falham**

Run: `cd apps/afya-assist-agent && uv run pytest tests/test_skills.py -v`
Expected: 4 testes novos falham com `ImportError` em `SkillSpec` / `load_skill_specs`.

- [ ] **Step 3: Implementar `SkillSpec`, `_parse_skill_file`, `load_skill_specs`**

(a) Adicionar o import de `yaml` no topo do arquivo, depois dos imports existentes:

```python
import yaml
```

(b) Logo abaixo das constantes existentes (`_NAME_RE`, `_MAX_NAME_LEN`), adicionar:

```python
_MD_SUFFIXES = {".md", ".markdown"}
_FRONTMATTER_RE = re.compile(r"^---\s*\n(.*?)\n---\s*\n", re.DOTALL)
_MAX_DESCRIPTION_LEN = 1024
```

(c) Anexar ao final do arquivo `src/afya_assist_agent/skills.py`:

```python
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
        if p.is_file() and p.suffix in _MD_SUFFIXES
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
```

- [ ] **Step 4: Rodar testes para confirmar que passam**

Run: `cd apps/afya-assist-agent && uv run pytest tests/test_skills.py -v`
Expected: tudo verde (testes anteriores + 4 novos).

- [ ] **Step 5: Lint**

Run: `cd apps/afya-assist-agent && uv run ruff check src tests`
Expected: clean.

- [ ] **Step 6: Commit**

```bash
git add apps/afya-assist-agent/src/afya_assist_agent/skills.py \
        apps/afya-assist-agent/tests/test_skills.py
git commit -m "$(cat <<'EOF'
feat(afya-assist-agent): load skill specs from MD files (happy path)

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>
EOF
)"
```

---

## Task 4: `load_skill_specs` validações (skip+log)

**Files:**
- Modify: `apps/afya-assist-agent/tests/test_skills.py`

Toda a lógica de validação já está em `_parse_skill_file` da Task 3; aqui só escrevemos os testes que cobrem cada caminho de skip.

- [ ] **Step 1: Escrever testes de skip**

Anexe ao final de `tests/test_skills.py`:

```python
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
    assert any("name" in r.message.lower() for r in caplog.records)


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
    têm `name: dup` legal e bate com seus stems — o segundo a ser visto
    em ordem alfabética é pulado como duplicata."""
    body = _VALID_BODY.replace("triagem-clinica", "dup")
    _write(tmp_path / "dup.md", body)
    _write(tmp_path / "dup.markdown", body)

    with caplog.at_level("WARNING", logger="afya_assist_agent.skills"):
        specs = load_skill_specs(tmp_path)

    assert [s.name for s in specs] == ["dup"]
    assert any("duplicate" in r.message.lower() for r in caplog.records)
```

- [ ] **Step 2: Rodar a suite**

Run: `cd apps/afya-assist-agent && uv run pytest tests/test_skills.py -v`
Expected: tudo verde — todos esses caminhos já estão cobertos pela implementação da Task 3.

- [ ] **Step 3: Lint**

Run: `cd apps/afya-assist-agent && uv run ruff check src tests`
Expected: clean.

- [ ] **Step 4: Commit**

```bash
git add apps/afya-assist-agent/tests/test_skills.py
git commit -m "$(cat <<'EOF'
test(afya-assist-agent): cover skill spec validation skips

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>
EOF
)"
```

---

## Task 5: `materialize_skills` (tmpdir + atexit cleanup)

**Files:**
- Modify: `apps/afya-assist-agent/src/afya_assist_agent/skills.py`
- Modify: `apps/afya-assist-agent/tests/test_skills.py`

- [ ] **Step 1: Escrever testes para `materialize_skills`**

Anexe ao final de `tests/test_skills.py`:

```python
import atexit
import shutil

from afya_assist_agent.skills import materialize_skills


def _spec(name: str, content: str | None = None) -> SkillSpec:
    return SkillSpec(
        name=name,
        description=f"description for {name}",
        raw_content=content or f"---\nenabled: true\nname: {name}\ndescription: x\n---\n\nbody for {name}\n",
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
```

- [ ] **Step 2: Rodar testes para confirmar que falham**

Run: `cd apps/afya-assist-agent && uv run pytest tests/test_skills.py -v`
Expected: 4 testes novos falham com `ImportError` em `materialize_skills`.

- [ ] **Step 3: Implementar `materialize_skills`**

(a) Adicionar os imports no topo do arquivo, junto com os existentes:

```python
import atexit
import shutil
import tempfile
```

(b) Anexar ao final do arquivo `src/afya_assist_agent/skills.py`:

```python
def materialize_skills(specs: list[SkillSpec]) -> Path | None:
    """Write each spec to `<tmpdir>/<name>/SKILL.md` and return the tmpdir.

    Returns None when `specs` is empty. The tmpdir is registered with
    `atexit` for cleanup at process exit. On any IO failure mid-write,
    logs ERROR, tears down whatever was created, and returns None — the
    server keeps running without skills.
    """
    if not specs:
        return None

    tmpdir_str = tempfile.mkdtemp(prefix="afya-skills-")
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
```

- [ ] **Step 4: Rodar testes para confirmar que passam**

Run: `cd apps/afya-assist-agent && uv run pytest tests/test_skills.py -v`
Expected: tudo verde.

- [ ] **Step 5: Lint**

Run: `cd apps/afya-assist-agent && uv run ruff check src tests`
Expected: clean.

- [ ] **Step 6: Commit**

```bash
git add apps/afya-assist-agent/src/afya_assist_agent/skills.py \
        apps/afya-assist-agent/tests/test_skills.py
git commit -m "$(cat <<'EOF'
feat(afya-assist-agent): materialize skill specs into tmpdir

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>
EOF
)"
```

---

## Task 6: `build_agent` aceita `skills_dir`

**Files:**
- Modify: `apps/afya-assist-agent/src/afya_assist_agent/agent.py`
- Modify: `apps/afya-assist-agent/tests/test_agent.py`

- [ ] **Step 1: Escrever testes**

Anexe ao final de `tests/test_agent.py`:

```python
from pathlib import Path


def test_build_agent_without_skills_dir_omits_skills_and_backend(monkeypatch):
    captured: dict[str, object] = {}

    def fake_create(**kwargs):
        captured.update(kwargs)
        return "AGENT"

    monkeypatch.setattr(agent_module, "create_deep_agent", fake_create)

    build_agent(llm="LLM")

    assert "skills" not in captured
    assert "backend" not in captured


def test_build_agent_with_skills_dir_passes_skills_and_backend(monkeypatch):
    captured: dict[str, object] = {}

    def fake_create(**kwargs):
        captured.update(kwargs)
        return "AGENT"

    captured_backend_args: dict[str, object] = {}

    class FakeBackend:
        def __init__(self, **kwargs):
            captured_backend_args.update(kwargs)

    monkeypatch.setattr(agent_module, "create_deep_agent", fake_create)
    monkeypatch.setattr(agent_module, "FilesystemBackend", FakeBackend)

    build_agent(llm="LLM", skills_dir=Path("/tmp/some-skills"))

    assert captured["skills"] == ["/tmp/some-skills"]
    assert isinstance(captured["backend"], FakeBackend)
    assert captured_backend_args == {"root_dir": None, "virtual_mode": False}


def test_build_agent_with_none_skills_dir_omits_skills(monkeypatch):
    captured: dict[str, object] = {}

    def fake_create(**kwargs):
        captured.update(kwargs)
        return "AGENT"

    monkeypatch.setattr(agent_module, "create_deep_agent", fake_create)

    build_agent(llm="LLM", skills_dir=None)

    assert "skills" not in captured
    assert "backend" not in captured
```

- [ ] **Step 2: Rodar testes para confirmar que falham**

Run: `cd apps/afya-assist-agent && uv run pytest tests/test_agent.py -v`
Expected: 3 testes novos falham — `build_agent` ainda não aceita `skills_dir` e `agent_module` ainda não tem `FilesystemBackend`.

- [ ] **Step 3: Atualizar `agent.py`**

Substituir o conteúdo de `src/afya_assist_agent/agent.py` por:

```python
"""Build the Deep Agent that powers the `ask_agent` MCP tool."""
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
    kwargs: dict = {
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
```

- [ ] **Step 4: Rodar suite**

Run: `cd apps/afya-assist-agent && uv run pytest -q && uv run ruff check src tests`
Expected: tudo verde.

- [ ] **Step 5: Commit**

```bash
git add apps/afya-assist-agent/src/afya_assist_agent/agent.py \
        apps/afya-assist-agent/tests/test_agent.py
git commit -m "$(cat <<'EOF'
feat(afya-assist-agent): accept skills_dir in build_agent

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>
EOF
)"
```

---

## Task 7: Wire skills no `server.py:main()`

**Files:**
- Modify: `apps/afya-assist-agent/src/afya_assist_agent/server.py`

`main()` não tem teste unitário hoje (ver `tests/test_server.py` — só testa `_ask_agent` e `create_mcp_server`). Mantemos esse contrato e adicionamos o wiring por integração via logs em uma smoke test manual ao final.

- [ ] **Step 1: Editar `server.py:main()` para carregar skills**

(a) Atualizar o import de `afya_assist_agent.skills` (módulo novo):

No topo de `src/afya_assist_agent/server.py`, depois do bloco que importa de `afya_assist_agent.mcps`, adicionar:

```python
from afya_assist_agent.skills import load_skill_specs, materialize_skills
```

(b) Em `main()`, depois do bloco que constrói `subagents` (já existente) e antes de `tool_description = build_ask_agent_description(...)`, adicionar:

```python
    skill_specs = load_skill_specs(settings.skills_dir)
    skills_root = materialize_skills(skill_specs)
    logger.info(
        "loaded %d skill(s): %s",
        len(skill_specs),
        [s.name for s in skill_specs],
    )
```

(c) Atualizar a chamada de `build_agent` para passar `skills_dir`:

Trocar a linha:
```python
    agent = build_agent(llm, subagents=subagents)
```
por:
```python
    agent = build_agent(llm, subagents=subagents, skills_dir=skills_root)
```

- [ ] **Step 2: Rodar a suite completa para garantir que nada quebrou**

Run: `cd apps/afya-assist-agent && uv run pytest -q && uv run ruff check src tests`
Expected: tudo verde.

- [ ] **Step 3: Smoke import**

Run: `cd apps/afya-assist-agent && uv run python -c "from afya_assist_agent.server import main; print('ok')"`
Expected: `ok`.

- [ ] **Step 4: Commit**

```bash
git add apps/afya-assist-agent/src/afya_assist_agent/server.py
git commit -m "$(cat <<'EOF'
feat(afya-assist-agent): wire skills into server main()

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>
EOF
)"
```

---

## Task 8: `skills/` directory + README

**Files:**
- Create: `apps/afya-assist-agent/skills/README.md`

- [ ] **Step 1: Criar o diretório e o README**

```bash
mkdir -p apps/afya-assist-agent/skills
```

Criar `apps/afya-assist-agent/skills/README.md` com:

````markdown
# Skills

Cada arquivo `.md` (ou `.markdown`) neste diretório descreve **uma**
skill que o `afya-assist-agent` deve conhecer. No startup, o app
escaneia este diretório, carrega os MDs habilitados, materializa o
formato esperado pelo `SkillsMiddleware` do `deepagents` num tmpdir,
e expõe nome+descrição de cada skill no system prompt do agent. O
corpo da skill é lido on-demand pelo agent via `read_file`
(progressive disclosure).

Adicionar uma skill = criar um arquivo aqui. Remover = apagar o arquivo
(ou marcar `enabled: false`). Restart do processo é necessário.

## Schema do frontmatter

| Campo | Tipo | Obrig. | O que é |
|---|---|---|---|
| `enabled` | boolean | **sim** | `true` para a skill ser carregada. Sem default — esquecer = log WARN e skip. |
| `name` | string | sim | Identificador único. Regex `^[a-z0-9][a-z0-9-]*$`, 1–64 chars, sem `--`, sem leading/trailing `-`. **Precisa bater com o stem do filename** (`triagem-clinica.md` ↔ `name: triagem-clinica`). |
| `description` | string | sim | Frase em PT-BR explicando ao agent **quando** acionar esta skill (≤1024 chars). |

Nada de `prompt`, `headers`, `allowed-tools`, `license` ou
`compatibility` — esta versão é mínima por design.

## Exemplo

```markdown
---
enabled: true
name: triagem-clinica
description: |
  Quando o usuário descreve sintomas e pede triagem inicial,
  organize-os por sistema (cardio, resp, neuro...) e sugira
  próximos passos diagnósticos.
---

# Triagem clínica

## Quando usar
- Usuário descreve sintomas múltiplos sem hipótese fechada.
- Pedido explícito de "triar" ou "organizar queixas".

## Como proceder
1. Liste queixas por sistema.
2. Identifique red flags.
3. Sugira hipóteses diagnósticas em ordem de probabilidade.
```

## Comportamento em erro

Todos os erros (frontmatter ausente, YAML malformado, campo faltando,
`name` regex inválido, `name`/filename mismatch, `description` >1024
chars, nome duplicado entre arquivos, falha ao escrever no tmpdir)
resultam em **skip + log WARN**. O app sobe mesmo que nenhuma skill
carregue.

`enabled: false` é **skip silencioso** (log DEBUG apenas).
````

- [ ] **Step 2: Commit**

```bash
git add apps/afya-assist-agent/skills/README.md
git commit -m "$(cat <<'EOF'
docs(afya-assist-agent): add skills/ directory + README

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>
EOF
)"
```

---

## Task 9: README do app + .env.example

**Files:**
- Modify: `apps/afya-assist-agent/README.md`
- Modify: `apps/afya-assist-agent/.env.example`

- [ ] **Step 1: Adicionar `SKILLS_DIR` na tabela de envs do README**

Em `apps/afya-assist-agent/README.md`, na tabela "Variáveis de ambiente", adicionar uma linha nova logo depois da linha do `MCPS_DIR`:

```markdown
| `SKILLS_DIR` | não | `./skills` | Diretório onde o app procura MDs descrevendo skills (ver `skills/README.md`). |
```

- [ ] **Step 2: Adicionar seção "Skills" no README**

Em `apps/afya-assist-agent/README.md`, depois da seção `## MCPs externos`, adicionar:

````markdown
## Skills

O agent também pode ser estendido com **skills**: instruções e
workflows declarados em `.md` flat em `skills/`. Cada skill habilitada
é exposta ao Deep Agent via o `SkillsMiddleware` nativo, com
progressive disclosure (apenas nome+descrição vão pro system prompt;
o corpo é lido on-demand pelo agent quando ele decide acionar a skill).

Schema do frontmatter e exemplo: [`skills/README.md`](./skills/README.md).

Exemplo mínimo:

```markdown
---
enabled: true
name: triagem-clinica
description: Quando o usuário descreve sintomas, organize por sistema.
---

# Triagem clínica
...
```

No log do startup você deve ver:

```
loaded 1 skill(s): ['triagem-clinica']
```
````

- [ ] **Step 3: Adicionar linha em `.env.example`**

Anexar ao final de `apps/afya-assist-agent/.env.example`:

```bash

# Optional: override the skills directory (default: ./skills)
# SKILLS_DIR=
```

- [ ] **Step 4: Verificar lint final**

Run: `cd apps/afya-assist-agent && uv run pytest -q && uv run ruff check src tests`
Expected: tudo verde.

- [ ] **Step 5: Commit**

```bash
git add apps/afya-assist-agent/README.md \
        apps/afya-assist-agent/.env.example
git commit -m "$(cat <<'EOF'
docs(afya-assist-agent): document SKILLS_DIR and skills setup in README

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>
EOF
)"
```

---

## Task 10: Verificação manual end-to-end

**Files:** nenhum — só smoke test.

- [ ] **Step 1: Criar uma skill de teste**

Criar `apps/afya-assist-agent/skills/test-smoke.md` (vai ser removida ao final):

```markdown
---
enabled: true
name: test-smoke
description: |
  Skill de smoke test. Se o usuário pedir "ping", responda "pong-smoke".
---

# Test smoke

Se o usuário disser **exatamente** "ping", responda **exatamente**
"pong-smoke" e nada mais.
```

- [ ] **Step 2: Subir o servidor e conferir o log**

Run (em um terminal):
```bash
cd apps/afya-assist-agent && uv run afya-assist-agent
```

Expected log includes:
```
loaded 1 skill(s): ['test-smoke']
afya-assist-agent model=... listening on 127.0.0.1:4003/mcp
```

- [ ] **Step 3: Chamar via MCP Inspector**

Em outro terminal:
```bash
npx @modelcontextprotocol/inspector http://127.0.0.1:4003/mcp
```

No Inspector:
1. Tools → List → `ask_agent` aparece.
2. Tools → Call `ask_agent` com `{"query": "ping"}`.
3. Esperado: resposta contém `pong-smoke` (o agent leu a skill e seguiu a instrução).

> Se as credenciais Databricks não forem válidas o passo 3 vai retornar
> `[error] ...`. Nesse caso, a verificação de **carregamento** já está
> feita pelo log do passo 2; o passo 3 é só para confirmar o efeito da
> progressive disclosure quando o LLM responde de fato.

- [ ] **Step 4: Limpar a skill de teste**

```bash
rm apps/afya-assist-agent/skills/test-smoke.md
```

- [ ] **Step 5: Confirmar a árvore limpa**

Run: `git status`
Expected: working tree clean (ou só com mudanças anteriores ao Task 10 já commitadas).

---

## Definition of Done

- [ ] `skills/<nome>.md` com frontmatter `enabled: true`, `name`, `description` é carregada no startup.
- [ ] `enabled: false` ou ausente → skip (silencioso vs WARN).
- [ ] `name` regex inválido, `name`/filename mismatch, `description` ausente/>1024, frontmatter ausente/malformado, duplicata → todos skip + WARN.
- [ ] Diretório ausente / vazio → server sobe sem skills, sem crash.
- [ ] `SKILLS_DIR` env var sobrescreve o default `./skills`.
- [ ] Tmpdir materializado é limpo no `atexit`.
- [ ] Suite `pytest` e `ruff check` verdes.
- [ ] Smoke test manual passa.
- [ ] `skills/README.md` e seção "Skills" no README principal estão escritos.
