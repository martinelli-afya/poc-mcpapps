# Afya Assist Agent — MCPs externos como subagents via YAML — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Dar ao `apps/afya-assist-agent` a capacidade de carregar MCPs externos por arquivo YAML em `apps/afya-assist-agent/mcps/`. Cada MCP habilitado vira um subagent do Deep Agent. A tool MCP `ask_agent` ganha uma description composta dinamicamente que lista as capacidades carregadas.

**Architecture:** Novo módulo `mcps.py` faz o trabalho pesado (parse YAML, validar, expandir envs, conectar via `MultiServerMCPClient`, montar dicts de subagent). `agent.py` e `server.py` recebem mudanças mínimas para receber `subagents` e `tool_description`. `config.py` ganha `mcps_dir`. Resiliência: skip+log para todos os erros de config e MCP — app nunca cai.

**Tech Stack:** Python 3.12, `mcp` (FastMCP), `deepagents`, `langchain-openai`, **`langchain-mcp-adapters`** (nova dep), **`pyyaml`** (nova dep), `pytest` + `pytest-asyncio`, `ruff`.

**Spec:** `docs/superpowers/specs/2026-05-18-afya-assist-mcp-subagents-design.md` (commits `9abe90c`, `f58379c`).

**Branch:** já em `feat/afya-assist-agent`. Não trocar.

---

## File Structure

**Criar:**
- `apps/afya-assist-agent/src/afya_assist_agent/mcps.py` — `McpSpec`, `load_mcp_specs`, `build_mcp_subagents`, `build_ask_agent_description`, `_default_prompt`, `_expand_env`. Único módulo que conhece YAML, `MultiServerMCPClient` e o shape do subagent dict.
- `apps/afya-assist-agent/tests/test_mcps.py` — testes para tudo de `mcps.py`.
- `apps/afya-assist-agent/tests/test_agent.py` — testes do novo parâmetro `subagents=` de `build_agent`.
- `apps/afya-assist-agent/mcps/` — diretório de configuração (commitado).
- `apps/afya-assist-agent/mcps/README.md` — explica o formato e mostra exemplo.

**Modificar:**
- `apps/afya-assist-agent/pyproject.toml` — adicionar deps `langchain-mcp-adapters` e `pyyaml`.
- `apps/afya-assist-agent/src/afya_assist_agent/config.py` — campo `mcps_dir` em `Settings`, leitura de `MCPS_DIR` em `load_settings`.
- `apps/afya-assist-agent/src/afya_assist_agent/agent.py` — `build_agent` aceita `subagents=`; `INSTRUCTIONS` menciona delegação.
- `apps/afya-assist-agent/src/afya_assist_agent/server.py` — `create_mcp_server` aceita `tool_description=` e o repassa para `@mcp.tool(description=...)`. `main()` orquestra load_mcp_specs → build_mcp_subagents → build_ask_agent_description → build_agent.
- `apps/afya-assist-agent/tests/conftest.py` — adicionar `MCPS_DIR` à lista de envs isoladas.
- `apps/afya-assist-agent/tests/test_config.py` — assertions sobre `mcps_dir`.
- `apps/afya-assist-agent/tests/test_llm.py` — instâncias de `Settings(...)` recebem o novo campo `mcps_dir`.
- `apps/afya-assist-agent/tests/test_server.py` — teste de `create_mcp_server(tool_description=...)`.
- `apps/afya-assist-agent/README.md` — menção a `MCPS_DIR`, formato dos YAMLs, smoke test com `mcp-forms`/`mcp-consultations`.
- `apps/afya-assist-agent/.env.example` — linha opcional `# MCPS_DIR=`.

---

## Task 1: Adicionar dependências

**Files:**
- Modify: `apps/afya-assist-agent/pyproject.toml`

- [ ] **Step 1: Adicionar `langchain-mcp-adapters` e `pyyaml` em `[project] dependencies`**

Edite `apps/afya-assist-agent/pyproject.toml`, substituindo o bloco de dependencies para ficar:

```toml
dependencies = [
    "mcp>=1.27.1",
    "deepagents>=0.6.1",
    "langchain-openai>=1.2.1",
    "langchain-mcp-adapters>=0.1.6",
    "pyyaml>=6.0.2",
    "python-dotenv>=1.2.2",
]
```

- [ ] **Step 2: Resolver lockfile**

Run: `cd apps/afya-assist-agent && uv sync`
Expected: instalação dos novos pacotes sem erro; `uv.lock` atualizado.

- [ ] **Step 3: Smoke import**

Run: `cd apps/afya-assist-agent && uv run python -c "import yaml; from langchain_mcp_adapters.client import MultiServerMCPClient; print('ok')"`
Expected: `ok`.

- [ ] **Step 4: Garantir que a suite atual ainda passa**

Run: `cd apps/afya-assist-agent && uv run pytest -q && uv run ruff check src tests`
Expected: tudo verde.

- [ ] **Step 5: Commit**

```bash
git add apps/afya-assist-agent/pyproject.toml apps/afya-assist-agent/uv.lock
git commit -m "$(cat <<'EOF'
chore(afya-assist-agent): add langchain-mcp-adapters + pyyaml deps

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>
EOF
)"
```

---

## Task 2: Isolar `MCPS_DIR` no conftest

**Files:**
- Modify: `apps/afya-assist-agent/tests/conftest.py`

- [ ] **Step 1: Adicionar `MCPS_DIR` à tupla `_ENV_VARS`**

Edite `tests/conftest.py` mudando a tupla:

```python
_ENV_VARS = (
    "DATABRICKS_BASE_URL",
    "DATABRICKS_TOKEN",
    "DATABRICKS_MODEL",
    "MCP_AGENT_HOST",
    "MCP_AGENT_PORT",
    "LOG_LEVEL",
    "MCPS_DIR",
)
```

- [ ] **Step 2: Rodar suite para garantir que nada quebrou**

Run: `cd apps/afya-assist-agent && uv run pytest -q`
Expected: tudo passa.

- [ ] **Step 3: Commit**

```bash
git add apps/afya-assist-agent/tests/conftest.py
git commit -m "$(cat <<'EOF'
test(afya-assist-agent): isolate MCPS_DIR env var in conftest

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>
EOF
)"
```

---

## Task 3: Settings ganha `mcps_dir`

**Files:**
- Modify: `apps/afya-assist-agent/src/afya_assist_agent/config.py`
- Test: `apps/afya-assist-agent/tests/test_config.py`

- [ ] **Step 1: Escrever testes falhos para `mcps_dir`**

Acrescente ao final de `tests/test_config.py`:

```python
def test_load_settings_default_mcps_dir(monkeypatch):
    _set_required(monkeypatch)

    s = load_settings()

    # default aponta para <app_root>/mcps; basta verificar o final do path
    assert s.mcps_dir.name == "mcps"
    assert s.mcps_dir.is_absolute()


def test_load_settings_mcps_dir_override(monkeypatch, tmp_path):
    _set_required(monkeypatch)
    custom = tmp_path / "custom-mcps"
    monkeypatch.setenv("MCPS_DIR", str(custom))

    s = load_settings()

    assert s.mcps_dir == custom
```

- [ ] **Step 2: Rodar e verificar que falham**

Run: `cd apps/afya-assist-agent && uv run pytest tests/test_config.py::test_load_settings_default_mcps_dir tests/test_config.py::test_load_settings_mcps_dir_override -v`
Expected: ambos falham (campo `mcps_dir` não existe em `Settings`).

- [ ] **Step 3: Adicionar `mcps_dir` ao `Settings` e `load_settings`**

Edite `src/afya_assist_agent/config.py` para o conteúdo final abaixo (mantém comportamento existente; só acrescenta `mcps_dir`):

```python
"""Environment-driven settings for the Afya Assist Agent."""
from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

from dotenv import load_dotenv

_REQUIRED = ("DATABRICKS_BASE_URL", "DATABRICKS_TOKEN", "DATABRICKS_MODEL")

# Pinned to the app's own directory so running `uv run afya-assist-agent`
# from anywhere in the monorepo doesn't accidentally pick up an unrelated
# `.env` farther up the tree.
_APP_ROOT = Path(__file__).resolve().parents[2]
_APP_ENV_FILE = _APP_ROOT / ".env"
_DEFAULT_MCPS_DIR = _APP_ROOT / "mcps"


@dataclass(frozen=True)
class Settings:
    databricks_base_url: str
    databricks_token: str
    model: str
    host: str
    port: int
    log_level: str
    mcps_dir: Path


def load_settings() -> Settings:
    """Load settings from environment (and the app's `.env` if present)."""
    load_dotenv(_APP_ENV_FILE)  # no-op if file doesn't exist

    missing = [name for name in _REQUIRED if not os.environ.get(name)]
    if missing:
        raise ValueError(f"Missing required environment variable(s): {', '.join(missing)}")

    port_raw = os.environ.get("MCP_AGENT_PORT", "4003")
    try:
        port = int(port_raw)
    except ValueError as e:
        raise ValueError(f"MCP_AGENT_PORT must be an integer, got {port_raw!r}") from e

    mcps_dir_raw = os.environ.get("MCPS_DIR")
    mcps_dir = Path(mcps_dir_raw) if mcps_dir_raw else _DEFAULT_MCPS_DIR

    return Settings(
        databricks_base_url=os.environ["DATABRICKS_BASE_URL"],
        databricks_token=os.environ["DATABRICKS_TOKEN"],
        model=os.environ["DATABRICKS_MODEL"],
        host=os.environ.get("MCP_AGENT_HOST", "127.0.0.1"),
        port=port,
        log_level=os.environ.get("LOG_LEVEL", "INFO"),
        mcps_dir=mcps_dir,
    )
```

- [ ] **Step 4: Rodar os novos testes**

Run: `cd apps/afya-assist-agent && uv run pytest tests/test_config.py -v`
Expected: todos os de config passam.

- [ ] **Step 5: Rodar a suite inteira (test_llm vai quebrar — esperado)**

Run: `cd apps/afya-assist-agent && uv run pytest -q`
Expected: `test_llm.py` falha com `TypeError: missing 1 required positional argument: 'mcps_dir'`. (Será corrigido no próximo passo do mesmo task — manter foco.)

- [ ] **Step 6: Atualizar `test_llm.py` para passar `mcps_dir`**

Edite a instância de `Settings(...)` em `tests/test_llm.py` para incluir `mcps_dir=Path("/tmp/ignored")`. Acrescente o import `from pathlib import Path` no topo. Resultado final:

```python
from __future__ import annotations

from pathlib import Path

from afya_assist_agent import llm as llm_module
from afya_assist_agent.config import Settings


def test_build_llm_passes_databricks_params(monkeypatch):
    captured: dict[str, object] = {}

    class FakeChatOpenAI:
        def __init__(self, **kwargs):
            captured.update(kwargs)

    monkeypatch.setattr(llm_module, "ChatOpenAI", FakeChatOpenAI)

    settings = Settings(
        databricks_base_url="https://example.databricks.com/serving-endpoints",
        databricks_token="dapi-test-token",
        model="databricks-claude-sonnet-4",
        host="127.0.0.1",
        port=4003,
        log_level="INFO",
        mcps_dir=Path("/tmp/ignored"),
    )

    result = llm_module.build_llm(settings)

    assert isinstance(result, FakeChatOpenAI)
    assert captured["model"] == "databricks-claude-sonnet-4"
    assert captured["base_url"] == "https://example.databricks.com/serving-endpoints"
    assert captured["api_key"] == "dapi-test-token"
    assert captured["temperature"] == 0
```

- [ ] **Step 7: Rodar suite inteira novamente**

Run: `cd apps/afya-assist-agent && uv run pytest -q && uv run ruff check src tests`
Expected: tudo verde.

- [ ] **Step 8: Commit**

```bash
git add apps/afya-assist-agent/src/afya_assist_agent/config.py \
        apps/afya-assist-agent/tests/test_config.py \
        apps/afya-assist-agent/tests/test_llm.py
git commit -m "$(cat <<'EOF'
feat(afya-assist-agent): add mcps_dir to Settings

Lê MCPS_DIR opcional do env (default <app_root>/mcps) para o
módulo de carga de MCPs que vem a seguir.

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>
EOF
)"
```

---

## Task 4: `_expand_env` em `mcps.py`

**Files:**
- Create: `apps/afya-assist-agent/src/afya_assist_agent/mcps.py`
- Create: `apps/afya-assist-agent/tests/test_mcps.py`

- [ ] **Step 1: Escrever testes falhos**

Crie `tests/test_mcps.py` com:

```python
from __future__ import annotations

from afya_assist_agent.mcps import _expand_env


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
```

- [ ] **Step 2: Rodar e verificar que falham**

Run: `cd apps/afya-assist-agent && uv run pytest tests/test_mcps.py -v`
Expected: erro de import (`mcps` não existe).

- [ ] **Step 3: Criar `mcps.py` com apenas o helper**

Crie `src/afya_assist_agent/mcps.py`:

```python
"""Load MCP server YAML configs and build Deep Agents subagent dicts."""
from __future__ import annotations

import logging
import os
import re

logger = logging.getLogger(__name__)

_ENV_VAR_RE = re.compile(r"\$\{([A-Za-z_][A-Za-z0-9_]*)\}")


def _expand_env(value: str) -> str | None:
    """Expand `${VAR}` references in *value*.

    Returns the expanded string, or ``None`` if any referenced env var
    is unset. Callers treat ``None`` as "skip this spec".
    """
    missing: list[str] = []

    def replace(match: re.Match[str]) -> str:
        var = match.group(1)
        val = os.environ.get(var)
        if val is None:
            missing.append(var)
            return ""
        return val

    result = _ENV_VAR_RE.sub(replace, value)
    if missing:
        return None
    return result
```

- [ ] **Step 4: Rodar testes — devem passar**

Run: `cd apps/afya-assist-agent && uv run pytest tests/test_mcps.py -v`
Expected: 5 PASSED.

- [ ] **Step 5: Commit**

```bash
git add apps/afya-assist-agent/src/afya_assist_agent/mcps.py \
        apps/afya-assist-agent/tests/test_mcps.py
git commit -m "$(cat <<'EOF'
feat(afya-assist-agent): add _expand_env helper for MCP configs

Resolve \${VAR} em strings de YAML; retorna None se faltar alguma
env (sinaliza skip do spec inteiro).

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>
EOF
)"
```

---

## Task 5: `_default_prompt` template

**Files:**
- Modify: `apps/afya-assist-agent/src/afya_assist_agent/mcps.py`
- Modify: `apps/afya-assist-agent/tests/test_mcps.py`

- [ ] **Step 1: Escrever testes falhos**

Acrescente em `tests/test_mcps.py`:

```python
from afya_assist_agent.mcps import _default_prompt  # noqa: E402  — keep grouped


def test_default_prompt_contains_name_and_description():
    p = _default_prompt("mcp-forms", "Faz X com Y.")
    assert "mcp-forms" in p
    assert "Faz X com Y." in p


def test_default_prompt_strips_description_whitespace():
    p = _default_prompt("mcp-x", "   linha com padding   \n\n")
    assert "linha com padding" in p
    assert "linha com padding   \n\n" not in p
```

(Mova o novo `import` para junto do existente no topo:
`from afya_assist_agent.mcps import _default_prompt, _expand_env`.)

- [ ] **Step 2: Rodar e verificar que falham**

Run: `cd apps/afya-assist-agent && uv run pytest tests/test_mcps.py -v -k default_prompt`
Expected: ImportError em `_default_prompt`.

- [ ] **Step 3: Adicionar `_default_prompt` em `mcps.py`**

Acrescente em `src/afya_assist_agent/mcps.py` (depois de `_expand_env`):

```python
def _default_prompt(name: str, description: str) -> str:
    """System prompt usado quando o YAML do MCP não traz `prompt:`."""
    return (
        f'Você é o subagent "{name}". {description.strip()}\n\n'
        "Use as tools disponíveis para responder o pedido do orquestrador. "
        "Seja conciso e devolva o resultado pronto para ele consolidar."
    )
```

- [ ] **Step 4: Rodar e verificar que passam**

Run: `cd apps/afya-assist-agent && uv run pytest tests/test_mcps.py -v`
Expected: todos PASSED.

- [ ] **Step 5: Commit**

```bash
git add apps/afya-assist-agent/src/afya_assist_agent/mcps.py \
        apps/afya-assist-agent/tests/test_mcps.py
git commit -m "$(cat <<'EOF'
feat(afya-assist-agent): add _default_prompt template for MCP subagents

Fallback usado quando o YAML do MCP não define prompt:.

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>
EOF
)"
```

---

## Task 6: `McpSpec` + `load_mcp_specs` — happy path

**Files:**
- Modify: `apps/afya-assist-agent/src/afya_assist_agent/mcps.py`
- Modify: `apps/afya-assist-agent/tests/test_mcps.py`

- [ ] **Step 1: Escrever testes falhos do happy path**

Acrescente em `tests/test_mcps.py` (e ajuste imports — `McpSpec` e `load_mcp_specs`):

```python
from pathlib import Path

from afya_assist_agent.mcps import (
    McpSpec,
    _default_prompt,
    _expand_env,
    load_mcp_specs,
)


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
```

- [ ] **Step 2: Rodar e verificar que falham**

Run: `cd apps/afya-assist-agent && uv run pytest tests/test_mcps.py -v`
Expected: ImportError em `McpSpec`/`load_mcp_specs`.

- [ ] **Step 3: Implementar `McpSpec`, `load_mcp_specs` e `_parse_spec` (happy path)**

Acrescente em `src/afya_assist_agent/mcps.py` (no topo, depois dos imports/logger):

```python
from dataclasses import dataclass
from pathlib import Path

import yaml


_NAME_RE = re.compile(r"^[a-z0-9][a-z0-9_-]*$")
_YAML_SUFFIXES = {".yml", ".yaml"}


@dataclass(frozen=True)
class McpSpec:
    """Validada e pronta para uso. `headers` já com envs expandidos."""

    name: str
    description: str
    url: str
    prompt: str | None
    headers: dict[str, str]


def load_mcp_specs(mcps_dir: Path) -> list[McpSpec]:
    """Scan + parse + validate every `*.yml` / `*.yaml` under *mcps_dir*.

    Returns the list of valid, enabled specs. Skip+log for every error;
    never raises.
    """
    if not mcps_dir.exists() or not mcps_dir.is_dir():
        logger.info("no MCP specs dir at %s", mcps_dir)
        return []

    paths = sorted(
        p for p in mcps_dir.iterdir()
        if p.is_file() and p.suffix in _YAML_SUFFIXES
    )

    specs: list[McpSpec] = []
    seen_names: set[str] = set()
    for path in paths:
        spec = _parse_spec(path)
        if spec is None:
            continue
        if spec.name in seen_names:
            logger.warning("duplicate MCP name %r in %s, skipping", spec.name, path)
            continue
        seen_names.add(spec.name)
        specs.append(spec)

    if not specs:
        logger.info("no enabled MCP specs found at %s", mcps_dir)
    return specs


def _parse_spec(path: Path) -> McpSpec | None:
    """Parse + validate one YAML. Returns None on any error (skip+log)."""
    try:
        raw = yaml.safe_load(path.read_text(encoding="utf-8"))
    except yaml.YAMLError as e:
        logger.warning("malformed YAML in %s: %s", path, e)
        return None

    if not isinstance(raw, dict):
        logger.warning("YAML root in %s is not a mapping, skipping", path)
        return None

    enabled = raw.get("enabled")
    if not isinstance(enabled, bool):
        logger.warning("`enabled` missing or not bool in %s, skipping", path)
        return None
    if not enabled:
        logger.debug("%s has enabled=false, skipping", path)
        return None

    name = raw.get("name")
    if not isinstance(name, str) or not _NAME_RE.match(name):
        logger.warning("invalid or missing `name` in %s, skipping", path)
        return None

    description = raw.get("description")
    if not isinstance(description, str) or not description.strip():
        logger.warning("invalid or missing `description` in %s, skipping", path)
        return None

    url = raw.get("url")
    if not isinstance(url, str) or not url.strip():
        logger.warning("invalid or missing `url` in %s, skipping", path)
        return None

    prompt_raw = raw.get("prompt")
    if prompt_raw is not None and not isinstance(prompt_raw, str):
        logger.warning("`prompt` in %s is not a string, skipping", path)
        return None

    headers_raw = raw.get("headers")
    if headers_raw is None:
        headers_raw = {}
    if not isinstance(headers_raw, dict):
        logger.warning("`headers` in %s is not a mapping, skipping", path)
        return None

    expanded_headers: dict[str, str] = {}
    for k, v in headers_raw.items():
        if not isinstance(k, str) or not isinstance(v, str):
            logger.warning(
                "header %r in %s has non-string key or value, skipping",
                k,
                path,
            )
            return None
        expanded = _expand_env(v)
        if expanded is None:
            logger.warning(
                "header %r in %s references an undefined env var, skipping",
                k,
                path,
            )
            return None
        expanded_headers[k] = expanded

    return McpSpec(
        name=name,
        description=description,
        url=url,
        prompt=prompt_raw,
        headers=expanded_headers,
    )
```

- [ ] **Step 4: Rodar e verificar que passam**

Run: `cd apps/afya-assist-agent && uv run pytest tests/test_mcps.py -v`
Expected: todos PASSED.

- [ ] **Step 5: Commit**

```bash
git add apps/afya-assist-agent/src/afya_assist_agent/mcps.py \
        apps/afya-assist-agent/tests/test_mcps.py
git commit -m "$(cat <<'EOF'
feat(afya-assist-agent): load MCP YAML specs (happy path)

McpSpec + load_mcp_specs cobrem o caminho feliz: parse YAML válido,
envs expandidos em headers, retorna lista de specs prontas.

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>
EOF
)"
```

---

## Task 7: `load_mcp_specs` — validação de `enabled` e campos obrigatórios

**Files:**
- Modify: `apps/afya-assist-agent/tests/test_mcps.py`

(Nenhuma mudança em `mcps.py` esperada — a implementação já cobre. Os testes confirmam.)

- [ ] **Step 1: Escrever testes para `enabled` e validação básica**

Acrescente em `tests/test_mcps.py`:

```python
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

    with caplog.at_level("WARNING", logger="afya_assist_agent.mcps"):
        assert load_mcp_specs(tmp_path) == []
    assert any("enabled" in r.message.lower() for r in caplog.records)


def test_load_specs_skips_malformed_yaml(tmp_path, caplog):
    _write(tmp_path / "broken.yml", "this: is: not: valid: yaml: [")

    with caplog.at_level("WARNING", logger="afya_assist_agent.mcps"):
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

    with caplog.at_level("WARNING", logger="afya_assist_agent.mcps"):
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

    with caplog.at_level("WARNING", logger="afya_assist_agent.mcps"):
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

    with caplog.at_level("WARNING", logger="afya_assist_agent.mcps"):
        assert load_mcp_specs(tmp_path) == []
```

- [ ] **Step 2: Rodar e verificar que passam (a implementação já cobre)**

Run: `cd apps/afya-assist-agent && uv run pytest tests/test_mcps.py -v`
Expected: todos PASSED.

- [ ] **Step 3: Commit**

```bash
git add apps/afya-assist-agent/tests/test_mcps.py
git commit -m "$(cat <<'EOF'
test(afya-assist-agent): cover MCP spec enabled/required-field validation

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>
EOF
)"
```

---

## Task 8: `load_mcp_specs` — env expansion e nomes duplicados

**Files:**
- Modify: `apps/afya-assist-agent/tests/test_mcps.py`

- [ ] **Step 1: Escrever testes**

Acrescente em `tests/test_mcps.py`:

```python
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

    with caplog.at_level("WARNING", logger="afya_assist_agent.mcps"):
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

    with caplog.at_level("WARNING", logger="afya_assist_agent.mcps"):
        specs = load_mcp_specs(tmp_path)

    assert [s.url for s in specs] == ["http://127.0.0.1:9001/mcp"]
    assert any("duplicate" in r.message.lower() for r in caplog.records)


def test_load_specs_skips_non_mapping_root(tmp_path, caplog):
    _write(tmp_path / "list.yml", "- not\n- a\n- mapping\n")

    with caplog.at_level("WARNING", logger="afya_assist_agent.mcps"):
        assert load_mcp_specs(tmp_path) == []
    assert any("mapping" in r.message.lower() for r in caplog.records)
```

- [ ] **Step 2: Rodar e verificar que passam**

Run: `cd apps/afya-assist-agent && uv run pytest tests/test_mcps.py -v`
Expected: todos PASSED.

- [ ] **Step 3: Commit**

```bash
git add apps/afya-assist-agent/tests/test_mcps.py
git commit -m "$(cat <<'EOF'
test(afya-assist-agent): cover MCP spec env expansion + dup names + non-mapping root

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>
EOF
)"
```

---

## Task 9: `build_mcp_subagents`

**Files:**
- Modify: `apps/afya-assist-agent/src/afya_assist_agent/mcps.py`
- Modify: `apps/afya-assist-agent/tests/test_mcps.py`

- [ ] **Step 1: Escrever testes falhos**

Acrescente em `tests/test_mcps.py`:

```python
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest

from afya_assist_agent import mcps as mcps_module
from afya_assist_agent.mcps import build_mcp_subagents


def _spec(name="mcp-x", *, prompt=None, url="http://127.0.0.1:9001/mcp") -> McpSpec:
    return McpSpec(
        name=name,
        description=f"descrição de {name}",
        url=url,
        prompt=prompt,
        headers={},
    )


class _FakeClient:
    """Captures connections dict and serves tools per server name."""

    def __init__(self, connections):
        self.connections = connections

    async def get_tools(self, server_name):
        return _FakeClient.responses[server_name]


@pytest.mark.asyncio
async def test_build_subagents_returns_dicts(monkeypatch):
    fake_tool = SimpleNamespace(name="some_tool")
    _FakeClient.responses = {"mcp-a": [fake_tool]}
    monkeypatch.setattr(mcps_module, "MultiServerMCPClient", _FakeClient)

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
    _FakeClient.responses = {"mcp-a": [fake_tool]}
    monkeypatch.setattr(mcps_module, "MultiServerMCPClient", _FakeClient)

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

    with caplog.at_level("WARNING", logger="afya_assist_agent.mcps"):
        result = await build_mcp_subagents([_spec("mcp-a")])

    assert result == []
    assert any("unreachable" in r.message.lower() for r in caplog.records)


@pytest.mark.asyncio
async def test_build_subagents_skips_empty_tools(monkeypatch, caplog):
    _FakeClient.responses = {"mcp-a": []}
    monkeypatch.setattr(mcps_module, "MultiServerMCPClient", _FakeClient)

    with caplog.at_level("WARNING", logger="afya_assist_agent.mcps"):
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
```

- [ ] **Step 2: Rodar e verificar que falham**

Run: `cd apps/afya-assist-agent && uv run pytest tests/test_mcps.py -v -k build_subagents`
Expected: ImportError em `build_mcp_subagents`.

- [ ] **Step 3: Implementar `build_mcp_subagents`**

Acrescente em `src/afya_assist_agent/mcps.py` (no topo dos imports, ao lado de `yaml`):

```python
from langchain_mcp_adapters.client import MultiServerMCPClient
```

E ao final do arquivo:

```python
async def build_mcp_subagents(specs: list[McpSpec]) -> list[dict]:
    """Connect to every spec's MCP, list its tools, and return one
    Deep Agents subagent dict per MCP that exposed at least one tool.

    Skip+log on unreachable MCPs and on MCPs that expose zero tools.
    """
    if not specs:
        return []

    connections = {
        spec.name: {
            "transport": "streamable_http",
            "url": spec.url,
            "headers": spec.headers,
        }
        for spec in specs
    }
    client = MultiServerMCPClient(connections)

    subagents: list[dict] = []
    for spec in specs:
        try:
            tools = await client.get_tools(server_name=spec.name)
        except Exception as e:  # noqa: BLE001 — external boundary
            logger.warning("MCP %s unreachable: %s", spec.name, e)
            continue
        if not tools:
            logger.warning("MCP %s exposes no tools, skipping", spec.name)
            continue
        prompt = spec.prompt if spec.prompt else _default_prompt(spec.name, spec.description)
        subagents.append(
            {
                "name": spec.name,
                "description": spec.description.strip(),
                "system_prompt": prompt,
                "tools": tools,
            }
        )
    return subagents
```

- [ ] **Step 4: Rodar e verificar que passam**

Run: `cd apps/afya-assist-agent && uv run pytest tests/test_mcps.py -v`
Expected: todos PASSED.

- [ ] **Step 5: Commit**

```bash
git add apps/afya-assist-agent/src/afya_assist_agent/mcps.py \
        apps/afya-assist-agent/tests/test_mcps.py
git commit -m "$(cat <<'EOF'
feat(afya-assist-agent): build Deep Agents subagent dicts from MCP specs

Conecta via MultiServerMCPClient (streamable_http), lista tools por
server, skip+log para MCPs inalcançáveis ou sem tools.

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>
EOF
)"
```

---

## Task 10: `build_ask_agent_description`

**Files:**
- Modify: `apps/afya-assist-agent/src/afya_assist_agent/mcps.py`
- Modify: `apps/afya-assist-agent/tests/test_mcps.py`

- [ ] **Step 1: Escrever testes falhos**

Acrescente em `tests/test_mcps.py`:

```python
from afya_assist_agent.mcps import build_ask_agent_description


_BASE_DESC = "Envia uma pergunta para o Afya Assist Agent."


def test_build_description_empty_returns_static():
    assert build_ask_agent_description([]) == _BASE_DESC


def test_build_description_one_subagent():
    sub = {"name": "mcp-forms", "description": "Formulários clínicos."}
    out = build_ask_agent_description([sub])

    assert out.startswith(_BASE_DESC.split(".")[0])  # mesma frase inicial
    assert "Capacidades disponíveis:" in out
    assert "## mcp-forms" in out
    assert "Formulários clínicos." in out


def test_build_description_multiple_preserves_order():
    subs = [
        {"name": "mcp-forms", "description": "Formulários."},
        {"name": "mcp-consultations", "description": "Consultas."},
    ]
    out = build_ask_agent_description(subs)

    pos_forms = out.index("## mcp-forms")
    pos_cons = out.index("## mcp-consultations")
    assert pos_forms < pos_cons


def test_build_description_strips_trailing_whitespace():
    sub = {"name": "x", "description": "  com padding   \n\n"}
    out = build_ask_agent_description([sub])

    assert "## x" in out
    assert "com padding" in out
    assert "padding   \n\n" not in out  # foi strip-ado
```

- [ ] **Step 2: Rodar e verificar que falham**

Run: `cd apps/afya-assist-agent && uv run pytest tests/test_mcps.py -v -k build_description`
Expected: ImportError em `build_ask_agent_description`.

- [ ] **Step 3: Implementar `build_ask_agent_description`**

Acrescente ao final de `src/afya_assist_agent/mcps.py`:

```python
_ASK_AGENT_BASE_DESCRIPTION = "Envia uma pergunta para o Afya Assist Agent."

_ASK_AGENT_HEADER = (
    "Envia uma pergunta para o Afya Assist Agent. O agent decide "
    "internamente qual capacidade acionar; chame para qualquer pedido "
    "que caia em um dos domínios abaixo.\n\n"
    "Capacidades disponíveis:"
)


def build_ask_agent_description(subagents: list[dict]) -> str:
    """Compose the `ask_agent` MCP tool description from the loaded
    subagents.

    With no subagents, returns the static minimal description, matching
    the legacy behavior. Spec §4.1.
    """
    if not subagents:
        return _ASK_AGENT_BASE_DESCRIPTION

    blocks = [
        f"## {sub['name']}\n{sub['description'].strip()}"
        for sub in subagents
    ]
    return _ASK_AGENT_HEADER + "\n\n" + "\n\n".join(blocks)
```

- [ ] **Step 4: Rodar e verificar que passam**

Run: `cd apps/afya-assist-agent && uv run pytest tests/test_mcps.py -v`
Expected: todos PASSED.

- [ ] **Step 5: Lint do módulo**

Run: `cd apps/afya-assist-agent && uv run ruff check src/afya_assist_agent/mcps.py tests/test_mcps.py`
Expected: clean.

- [ ] **Step 6: Commit**

```bash
git add apps/afya-assist-agent/src/afya_assist_agent/mcps.py \
        apps/afya-assist-agent/tests/test_mcps.py
git commit -m "$(cat <<'EOF'
feat(afya-assist-agent): compose ask_agent description from subagents

Lista capacidades carregadas para o cliente upstream ver no
tools/list; fallback estático quando 0 subagents.

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>
EOF
)"
```

---

## Task 11: `agent.py` — aceitar `subagents=`

**Files:**
- Modify: `apps/afya-assist-agent/src/afya_assist_agent/agent.py`
- Create: `apps/afya-assist-agent/tests/test_agent.py`

- [ ] **Step 1: Escrever testes falhos**

Crie `tests/test_agent.py`:

```python
from __future__ import annotations

from afya_assist_agent import agent as agent_module
from afya_assist_agent.agent import build_agent


def test_build_agent_default_no_subagents(monkeypatch):
    captured: dict[str, object] = {}

    def fake_create(**kwargs):
        captured.update(kwargs)
        return "AGENT"

    monkeypatch.setattr(agent_module, "create_deep_agent", fake_create)

    result = build_agent(llm="LLM")

    assert result == "AGENT"
    assert captured["model"] == "LLM"
    assert captured["subagents"] == []
    assert "Afya Assist Agent" in captured["system_prompt"]


def test_build_agent_passes_subagents(monkeypatch):
    captured: dict[str, object] = {}

    def fake_create(**kwargs):
        captured.update(kwargs)
        return "AGENT"

    monkeypatch.setattr(agent_module, "create_deep_agent", fake_create)

    subs = [{"name": "mcp-x", "description": "d", "system_prompt": "p", "tools": []}]
    build_agent(llm="LLM", subagents=subs)

    assert captured["subagents"] == subs
```

- [ ] **Step 2: Rodar e verificar que falham**

Run: `cd apps/afya-assist-agent && uv run pytest tests/test_agent.py -v`
Expected: AssertionError em `subagents == []` (parâmetro ainda não passado).

- [ ] **Step 3: Atualizar `agent.py`**

Substitua o conteúdo de `src/afya_assist_agent/agent.py` por:

```python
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
```

- [ ] **Step 4: Rodar e verificar que passam**

Run: `cd apps/afya-assist-agent && uv run pytest tests/test_agent.py -v`
Expected: 2 PASSED.

- [ ] **Step 5: Rodar suite + lint**

Run: `cd apps/afya-assist-agent && uv run pytest -q && uv run ruff check src tests`
Expected: tudo verde.

- [ ] **Step 6: Commit**

```bash
git add apps/afya-assist-agent/src/afya_assist_agent/agent.py \
        apps/afya-assist-agent/tests/test_agent.py
git commit -m "$(cat <<'EOF'
feat(afya-assist-agent): accept subagents= in build_agent

Repassa lista para create_deep_agent e instruções pedem delegação
via task tool quando o domínio bater.

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>
EOF
)"
```

---

## Task 12: `create_mcp_server` — parâmetro `tool_description`

**Files:**
- Modify: `apps/afya-assist-agent/src/afya_assist_agent/server.py`
- Modify: `apps/afya-assist-agent/tests/test_server.py`

- [ ] **Step 1: Escrever teste falho**

Acrescente em `tests/test_server.py`:

```python
from afya_assist_agent.server import create_mcp_server


@pytest.mark.asyncio
async def test_create_mcp_server_uses_custom_tool_description():
    agent = SimpleNamespace(ainvoke=AsyncMock(return_value={"messages": []}))

    server = create_mcp_server(
        agent,
        host="127.0.0.1",
        port=4003,
        tool_description="capacidades custom aqui",
    )

    tools = await server.list_tools()
    ask_agent_tool = next(t for t in tools if t.name == "ask_agent")
    assert ask_agent_tool.description == "capacidades custom aqui"
```

- [ ] **Step 2: Rodar e verificar que falha**

Run: `cd apps/afya-assist-agent && uv run pytest tests/test_server.py::test_create_mcp_server_uses_custom_tool_description -v`
Expected: TypeError por `tool_description=` desconhecido.

- [ ] **Step 3: Atualizar `create_mcp_server`**

Edite `src/afya_assist_agent/server.py` substituindo a função `create_mcp_server` por:

```python
def create_mcp_server(
    agent,
    *,
    host: str = "127.0.0.1",
    port: int = 4003,
    tool_description: str = "Envia uma pergunta para o Afya Assist Agent.",
) -> FastMCP:
    """Create a stateless streamable-http FastMCP exposing `ask_agent`.

    `tool_description` is exposed as the MCP-level tool description
    visible to upstream clients in `tools/list`.
    """
    mcp = FastMCP(
        "afya-assist-agent",
        stateless_http=True,
        json_response=True,
        host=host,
        port=port,
        streamable_http_path="/mcp",
    )

    @mcp.tool(description=tool_description)
    async def ask_agent(query: str) -> str:
        return await _ask_agent(query, agent)

    return mcp
```

(O docstring antigo do `ask_agent` some — a description agora vem do parâmetro do decorator.)

- [ ] **Step 4: Rodar e verificar que passa**

Run: `cd apps/afya-assist-agent && uv run pytest tests/test_server.py -v`
Expected: tudo PASSED. Se a API real do FastMCP for `list_tools()` síncrona ou retornar `Tool` com `.description=None`, ajuste o teste (mas a expectativa é que funcione: FastMCP do SDK oficial expõe `await mcp.list_tools()` com `Tool.description` de string).

- [ ] **Step 5: Commit**

```bash
git add apps/afya-assist-agent/src/afya_assist_agent/server.py \
        apps/afya-assist-agent/tests/test_server.py
git commit -m "$(cat <<'EOF'
feat(afya-assist-agent): allow custom tool_description for ask_agent

Prepara o terreno para a description composta dos MCPs carregados.

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>
EOF
)"
```

---

## Task 13: `server.main()` — orquestração completa

**Files:**
- Modify: `apps/afya-assist-agent/src/afya_assist_agent/server.py`

- [ ] **Step 1: Reescrever `main()` para usar os módulos novos**

Edite `src/afya_assist_agent/server.py` substituindo `main()` (e os imports do topo) por:

```python
"""FastMCP server exposing the Afya Assist Agent as a single MCP tool."""
from __future__ import annotations

import asyncio
import logging

from mcp.server.fastmcp import FastMCP

from afya_assist_agent.agent import build_agent
from afya_assist_agent.config import load_settings
from afya_assist_agent.llm import build_llm
from afya_assist_agent.mcps import (
    build_ask_agent_description,
    build_mcp_subagents,
    load_mcp_specs,
)

logger = logging.getLogger(__name__)
```

(Mantenha `_ask_agent` e `create_mcp_server` como estão; só substitua `main`.)

E a função `main`:

```python
def main() -> None:
    """Process entry point: load settings, build agent, run streamable-http MCP."""
    settings = load_settings()
    logging.basicConfig(level=settings.log_level)
    llm = build_llm(settings)

    specs = load_mcp_specs(settings.mcps_dir)
    subagents = asyncio.run(build_mcp_subagents(specs))
    logger.info(
        "loaded %d MCP subagent(s): %s",
        len(subagents),
        [s["name"] for s in subagents],
    )

    tool_description = build_ask_agent_description(subagents)
    agent = build_agent(llm, subagents=subagents)
    mcp = create_mcp_server(
        agent,
        host=settings.host,
        port=settings.port,
        tool_description=tool_description,
    )
    logger.info(
        "afya-assist-agent model=%s listening on %s:%d/mcp",
        settings.model,
        settings.host,
        settings.port,
    )
    mcp.run(transport="streamable-http")
```

- [ ] **Step 2: Rodar suite + lint**

Run: `cd apps/afya-assist-agent && uv run pytest -q && uv run ruff check src tests`
Expected: tudo verde.

- [ ] **Step 3: Smoke: app sobe com `mcps/` ausente**

Crie um `.env` válido (a partir do `.env.example` — mesmo com credenciais falsas o servidor sobe; só a primeira chamada real ao LLM vai falhar). Garanta que `apps/afya-assist-agent/mcps/` **não existe** ainda.

Run (em outro terminal, sem deixar pendurado): `cd apps/afya-assist-agent && timeout 3 uv run afya-assist-agent || true`
Expected: log inclui `no MCP specs dir at .../mcps` e `loaded 0 MCP subagent(s): []` antes do timeout encerrar.

- [ ] **Step 4: Commit**

```bash
git add apps/afya-assist-agent/src/afya_assist_agent/server.py
git commit -m "$(cat <<'EOF'
feat(afya-assist-agent): wire MCP subagents into server main()

main() agora carrega specs, conecta MCPs, monta subagents,
compõe a description externa e instancia o Deep Agent.

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>
EOF
)"
```

---

## Task 14: Diretório `mcps/` + README

**Files:**
- Create: `apps/afya-assist-agent/mcps/.gitkeep`
- Create: `apps/afya-assist-agent/mcps/README.md`

- [ ] **Step 1: Criar pasta e `.gitkeep`**

Run: `mkdir -p apps/afya-assist-agent/mcps && touch apps/afya-assist-agent/mcps/.gitkeep`

- [ ] **Step 2: Escrever `apps/afya-assist-agent/mcps/README.md`**

```markdown
# MCP specs

Cada arquivo `.yml` (ou `.yaml`) neste diretório descreve **um** MCP
externo que o `afya-assist-agent` deve conhecer. No startup, o app
escaneia este diretório, carrega os YAMLs habilitados, e registra cada
MCP como um **subagent** do Deep Agent.

Adicionar um MCP = criar um arquivo aqui. Remover = apagar o arquivo
(ou marcar `enabled: false`). Restart do processo é necessário.

## Schema

| Campo | Tipo | Obrig. | O que é |
|---|---|---|---|
| `enabled` | boolean | **sim** | `true` para o MCP ser carregado. Sem default — esquecer = log warn e skip. |
| `name` | string | sim | Identificador único. Regex `^[a-z0-9][a-z0-9_-]*$`. Vira o nome do subagent. |
| `description` | string | sim | Frase em PT-BR explicando ao orquestrador *quando* chamar este subagent. Aparece na description da tool `ask_agent` visível ao cliente upstream. |
| `url` | string | sim | URL do endpoint MCP (streamable-http). |
| `prompt` | string (multi-line) | não | System prompt do subagent. Default: template injetando `name` e `description`. |
| `headers` | map[string,string] | não | Headers HTTP. Valores aceitam `${ENV_VAR}` (sem fallback — env ausente = skip do MCP). |

## Exemplo

```yaml
enabled: true
name: mcp-forms
description: |
  MCP que conhece formulários clínicos (CKD-EPI etc.) e permite
  obter o esquema do form e calcular resultados. Use quando o
  usuário pedir cálculo clínico ou estrutura de formulário.
url: http://127.0.0.1:3001/mcp
# prompt opcional — se omitido, usa template default
# headers opcional — não há auth nos MCPs internos deste monorepo hoje
```

## Comportamento em erro

Todos os erros (YAML inválido, campo faltando, env ausente, MCP
inalcançável, MCP sem tools, nome duplicado) resultam em **skip + log
WARN**. O app sobe mesmo que nenhum MCP carregue.

`enabled: false` é **skip silencioso** (log DEBUG apenas).
```

- [ ] **Step 3: Lint check (markdown não tem lint, só conferir que está limpo)**

Inspeção visual.

- [ ] **Step 4: Commit**

```bash
git add apps/afya-assist-agent/mcps/
git commit -m "$(cat <<'EOF'
docs(afya-assist-agent): add mcps/ directory + README

Pasta de configuração que o app escaneia no startup. README descreve
schema, comportamento de erro, e exemplo.

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>
EOF
)"
```

---

## Task 15: Atualizar README e `.env.example` do app

**Files:**
- Modify: `apps/afya-assist-agent/README.md`
- Modify: `apps/afya-assist-agent/.env.example`

- [ ] **Step 1: Acrescentar linha sobre `MCPS_DIR` em `.env.example`**

Edite `.env.example` adicionando ao final:

```
# Optional: override the MCP specs directory (default: ./mcps)
# MCPS_DIR=
```

- [ ] **Step 2: Atualizar README**

Acrescente em `apps/afya-assist-agent/README.md`, logo após a seção "Variáveis de ambiente":

```markdown
| `MCPS_DIR` | não | `./mcps` | Diretório onde o app procura YAMLs descrevendo MCPs externos (ver `mcps/README.md`). |
```

E acrescente uma nova seção logo antes da seção "Testes":

````markdown
## MCPs externos

O agent pode ser estendido com MCPs externos via arquivos YAML em
`mcps/`. Cada YAML habilitado vira um **subagent** do Deep Agent. Veja
o schema completo em [`mcps/README.md`](./mcps/README.md).

Exemplo realista usando os MCP Apps internos do monorepo:

```yaml
# mcps/mcp-forms.yml
enabled: true
name: mcp-forms
description: |
  MCP que conhece formulários clínicos (CKD-EPI etc.) e permite
  obter o esquema do form e calcular resultados.
url: http://127.0.0.1:3001/mcp
```

```yaml
# mcps/mcp-consultations.yml
enabled: true
name: mcp-consultations
description: |
  MCP que lista consultas de pacientes e expõe detalhes de uma
  consulta específica.
url: http://127.0.0.1:3002/mcp
```

Com isso, ao subir o app você deve ver no log:

```
loaded 2 MCP subagent(s): ['mcp-consultations', 'mcp-forms']
```

E no MCP Inspector, a tool `ask_agent` aparecerá com uma description
listando esses domínios.
````

- [ ] **Step 3: Commit**

```bash
git add apps/afya-assist-agent/README.md apps/afya-assist-agent/.env.example
git commit -m "$(cat <<'EOF'
docs(afya-assist-agent): document MCPS_DIR and external-MCP setup in README

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>
EOF
)"
```

---

## Task 16: Smoke test end-to-end manual

**Files:** nenhum a alterar. Esta task é verificação manual.

- [ ] **Step 1: Subir os MCP Apps internos**

Em um terminal: `cd /Users/mateus/projects/mcp-forms && bun run dev`
Expected: `mcp-forms` em :3001, `mcp-consultations` em :3002 (e o que mais o root subir).

- [ ] **Step 2: Criar dois YAMLs em `apps/afya-assist-agent/mcps/`**

Crie `apps/afya-assist-agent/mcps/mcp-forms.yml` e `apps/afya-assist-agent/mcps/mcp-consultations.yml` com o conteúdo do exemplo da seção 8 do spec (ver §8 do design doc).

- [ ] **Step 3: Subir o afya-assist-agent**

Em outro terminal: `cd apps/afya-assist-agent && uv run afya-assist-agent`
Expected log: `loaded 2 MCP subagent(s): ['mcp-consultations', 'mcp-forms']`.

- [ ] **Step 4: Inspector → tools/list**

Em outro terminal: `npx @modelcontextprotocol/inspector http://127.0.0.1:4003/mcp`
Verifique no UI: tool `ask_agent` tem description começando com "Envia uma pergunta para o Afya Assist Agent. O agent decide internamente..." e listando `## mcp-forms` e `## mcp-consultations`.

- [ ] **Step 5: Inspector → call `ask_agent`**

Call com `{"query":"liste os formulários disponíveis"}`. Resposta deve conter dado real do `mcp-forms` (ex: menção a CKD-EPI).

- [ ] **Step 6: Verificar resiliência — disable mcp-forms**

Edite `apps/afya-assist-agent/mcps/mcp-forms.yml` mudando `enabled: true` para `enabled: false`. Restart do afya-assist-agent.
Expected log: `loaded 1 MCP subagent(s): ['mcp-consultations']`. Sem WARN (skip silencioso).

- [ ] **Step 7: Verificar resiliência — URL morta**

Crie `apps/afya-assist-agent/mcps/dead.yml`:

```yaml
enabled: true
name: dead
description: aponta para nada
url: http://127.0.0.1:65535/mcp
```

Restart. Expected log: WARN `MCP dead unreachable: ...`; app continua subindo com os subagents válidos.

- [ ] **Step 8: Cleanup**

Reverter `enabled: true` em mcp-forms.yml. Remover `dead.yml`. (Os outros YAMLs ficam — eles são o exemplo committado dos critérios de pronto.)

- [ ] **Step 9: Commit dos YAMLs de exemplo**

```bash
git add apps/afya-assist-agent/mcps/mcp-forms.yml apps/afya-assist-agent/mcps/mcp-consultations.yml
git commit -m "$(cat <<'EOF'
chore(afya-assist-agent): add mcp-forms + mcp-consultations YAML specs

Conecta o afya-assist-agent aos MCP Apps internos do monorepo.

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>
EOF
)"
```

---

## Done

A partir daqui, todos os critérios de pronto do spec §10 estão satisfeitos:

- `uv sync` instala `langchain-mcp-adapters` + `pyyaml` sem erro. ✓ (Task 1)
- `uv run pytest` passa incluindo novos testes. ✓ (Tasks 3-12)
- `uv run ruff check` passa. ✓ (Tasks 10, 13)
- `mcps/` vazio → zero regressão. ✓ (Task 13 smoke)
- `mcps/mcp-forms.yml` (enabled) → 1 subagent + tool real. ✓ (Task 16)
- `enabled: false` → 0 subagents, sem WARN. ✓ (Task 16)
- YAML quebrado ou MCP offline → app sobe + WARN nominal. ✓ (Task 8, Task 16 step 7)
- `tools/list` mostra description composta. ✓ (Task 16 step 4)
- `mcps/README.md` explica formato e exemplo. ✓ (Task 14)
