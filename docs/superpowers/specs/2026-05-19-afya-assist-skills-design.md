# Afya Assist Agent — Skills carregadas de arquivos Markdown

**Status:** aprovado (brainstorming)
**Data:** 2026-05-19
**Escopo:** dar ao `apps/afya-assist-agent` a capacidade de carregar
**skills** declaradas como arquivos Markdown em
`apps/afya-assist-agent/skills/`. No startup, cada `.md` válido e
habilitado fica exposto ao Deep Agent via o `SkillsMiddleware` nativo do
`deepagents`, com progressive disclosure (metadata no system prompt;
corpo lido on-demand).

Specs antecedentes:
[2026-05-18-afya-assist-agent-design.md](./2026-05-18-afya-assist-agent-design.md),
[2026-05-18-afya-assist-mcp-subagents-design.md](./2026-05-18-afya-assist-mcp-subagents-design.md).

## 1. Contexto

Hoje `apps/afya-assist-agent` carrega MCPs externos a partir de YAMLs
em `mcps/`. Cada YAML habilitado vira um subagent do Deep Agent. O
mecanismo de declaração-via-arquivo é o que torna o app extensível sem
mudança de código.

Falta o equivalente para **skills**: conhecimento estruturado e
workflows que o agent deve seguir para tarefas que não precisam de tool
calls — ex. "como triar queixas", "como interpretar um laudo de função
renal", "checklist pré-prescrição". Hoje isso precisaria ser
hard-codado no `INSTRUCTIONS` do `agent.py`.

A biblioteca `deepagents` já oferece o `SkillsMiddleware` nativo
(implementa o Anthropic Agent Skills spec) com progressive disclosure:
o system prompt lista nome+descrição de cada skill; o agent decide
quando ler o corpo via `read_file`. Aproveitamos isso, mas adaptamos o
formato no disco para ser flat (1 arquivo = 1 skill), simétrico com
`mcps/`.

## 2. Decisões já tomadas (no brainstorming)

| Eixo | Decisão | Justificativa |
|---|---|---|
| Formato no disco | 1 `.md` flat = 1 skill | Simetria com `mcps/*.yml`. Drop de arquivo. |
| Consumo em runtime | Progressive disclosure via `SkillsMiddleware` nativo | Custo de contexto baixo mesmo com muitas skills. Padrão Anthropic. Zero código novo no caminho hot. |
| Bridge flat→middleware | Materialização em tmpdir no startup | Loader puro, sem plumbing por requisição. Tmpdir vive pelo processo, `atexit` faz cleanup. |
| Schema do frontmatter | Mínimo: `enabled`, `name`, `description` | YAGNI. `allowed-tools`/`license`/`compatibility` ficam fora desta versão. |
| Ativação | `enabled` (boolean) **obrigatório** | Mesmo padrão de MCPs: "ter o arquivo não basta". |
| Resiliência no startup | Skip + log para todas as falhas | App nunca cai por skill inválida. Estado mínimo (zero skills) é válido. |
| Localização | `apps/afya-assist-agent/skills/*.md` (commitado) | Sibling de `mcps/`. Override via env `SKILLS_DIR` (espelho de `MCPS_DIR`). |

## 3. Formato do arquivo skill

`skills/<nome>.md`:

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
- Usuário descreve sintomas múltiplos sem hipótese diagnóstica fechada.
- Pedido explícito de "triar" ou "organizar queixas".

## Como proceder
1. Liste queixas por sistema.
2. ...
```

### 3.1 Campos do frontmatter

| Campo | Tipo | Obrig. | Regra |
|---|---|---|---|
| `enabled` | boolean | **sim** | Sem default. Faltou ou não-bool → skip + WARN. `false` → skip silencioso (DEBUG). |
| `name` | string | sim | `^[a-z0-9][a-z0-9-]*$`, 1–64 chars, sem `--`, sem leading/trailing `-`. Bate com o regex do Agent Skills spec (compatível com `_validate_skill_name` do `SkillsMiddleware`). |
| `description` | string | sim | Não-vazia, ≤1024 chars. Deve explicar **quando** acionar a skill. Vai pro system prompt do agent (visível ao orquestrador). |

Sem `prompt`, `allowed-tools`, `license`, `compatibility`, `module` ou
`headers` por enquanto.

### 3.2 Convenção nome ↔ filename

O `name` no frontmatter precisa bater com o stem do filename
(`triagem-clinica.md` ↔ `name: triagem-clinica`). Se não bate, skip +
WARN. Isso elimina a ambiguidade "qual nome o agent vê" vs "qual
arquivo eu edito" e garante compatibilidade direta com a regra do
`SkillsMiddleware` (que valida `name` contra o nome do diretório pai
de `SKILL.md`).

## 4. Arquitetura

Novo módulo `src/afya_assist_agent/skills.py`, irmão de `mcps.py`. Duas
responsabilidades:

### 4.1 `load_skill_specs(skills_dir: Path) -> list[SkillSpec]`

Scaneia `skills_dir` por `*.md` (e `*.markdown`) em ordem alfabética
por path (espelho de `mcps.py` que faz `sorted(p for p in ...)`),
parseia frontmatter, valida, e devolve `SkillSpec`s.

```python
@dataclass(frozen=True)
class SkillSpec:
    name: str
    description: str
    raw_content: str  # o arquivo inteiro: frontmatter + body
    source_path: Path  # de onde veio (para logs)
```

`raw_content` carrega o conteúdo original porque o `SkillsMiddleware`
vai re-parsear o `SKILL.md` materializado — precisamos preservar
frontmatter intacto.

Diretório ausente / vazio → `[]`, sem warn. Sem skill válida → `[]`
com INFO. Erros individuais (frontmatter malformado, campo faltando,
`name`/filename mismatch, duplicata) → skip do arquivo + WARN.

### 4.2 `materialize_skills(specs: list[SkillSpec]) -> Path | None`

1. Se `specs` vazio → retorna `None`.
2. Cria tmpdir via `tempfile.mkdtemp(prefix="afya-skills-")`.
3. Para cada spec: cria `<tmpdir>/<name>/` e escreve `SKILL.md` com
   `raw_content`.
4. Registra `atexit.register(shutil.rmtree, tmpdir, ignore_errors=True)`.
5. Retorna `Path(tmpdir)`.

Se a criação do tmpdir ou a escrita de qualquer arquivo falhar → ERROR
log, tenta cleanup do que conseguiu criar, retorna `None`. O server
sobe sem skills.

### 4.3 Wiring no `agent.py`

`build_agent` ganha um parâmetro novo:

```python
def build_agent(llm, subagents=None, skills_dir: Path | None = None):
    kwargs = {"model": llm, "system_prompt": INSTRUCTIONS,
              "subagents": subagents or []}
    if skills_dir is not None:
        kwargs["skills"] = [str(skills_dir)]
        kwargs["backend"] = FilesystemBackend(
            root_dir=None, virtual_mode=False
        )
    return create_deep_agent(**kwargs)
```

`FilesystemBackend` é passado apenas quando há skills, para preservar
o comportamento atual em modo "sem skills". Configuração escolhida:

- `root_dir=None` — sem âncora a um diretório específico (cwd default).
- `virtual_mode=False` — explícito para suprimir o `DeprecationWarning`
  do `deepagents==0.5.x` e permitir paths absolutos do tmpdir
  (`/tmp/afya-skills-…/<name>/SKILL.md`) como `read_file` targets.

O agent usa esse backend para o `read_file` que ele invoca on-demand
sobre os paths absolutos retornados pelo `SkillsMiddleware`.

### 4.4 Wiring no `server.py:main()`

Espelho do bloco de MCPs:

```python
skill_specs = load_skill_specs(settings.skills_dir)
skills_root = materialize_skills(skill_specs)
logger.info("loaded %d skill(s): %s", len(skill_specs),
            [s.name for s in skill_specs])

agent = build_agent(llm, subagents=subagents, skills_dir=skills_root)
```

### 4.5 Settings

`Settings` ganha `skills_dir: Path` com default
`_APP_ROOT / "skills"`, override via `SKILLS_DIR`. Idêntico ao padrão
de `MCPS_DIR`.

```python
skills_dir_raw = os.environ.get("SKILLS_DIR")
skills_dir = Path(skills_dir_raw) if skills_dir_raw else _DEFAULT_SKILLS_DIR
```

## 5. Comportamento em erro

Mesmo princípio do `mcps.py`: skip + log, server sempre sobe.

| Situação | Ação | Nível |
|---|---|---|
| `skills/` não existe | retorna `[]` | INFO |
| Diretório vazio ou só com inválidas | retorna `[]` | INFO |
| Frontmatter ausente / YAML malformado | skip arquivo | WARN |
| `enabled` ausente ou não-bool | skip arquivo | WARN |
| `enabled: false` | skip silencioso | DEBUG |
| `name` ausente/regex-inválido | skip arquivo | WARN |
| `name` não bate com filename | skip arquivo | WARN |
| `description` ausente/vazia/>1024 chars | skip arquivo | WARN |
| `name` duplicado entre arquivos | mantém o primeiro, skip o segundo | WARN |
| Falha ao criar tmpdir ou escrever SKILL.md | retorna `None`, agent sobe sem skills | ERROR |

Nenhum caminho propaga exceção até `main()`.

## 6. Testes

`tests/test_skills.py`, espelhando `tests/test_mcps.py`:

- happy path: 2 skills válidas → 2 specs, ordem alfabética por filename.
- `materialize_skills` cria layout `<tmpdir>/<name>/SKILL.md` com
  conteúdo igual a `raw_content` (read/write UTF-8, mesma string).
- `enabled: false` → skip silencioso.
- `enabled` ausente → skip + WARN.
- `name` regex inválido → skip + WARN.
- `name` não bate com filename → skip + WARN.
- `description` > 1024 chars → skip + WARN.
- Frontmatter malformado (YAML quebrado) → skip + WARN.
- Frontmatter ausente (arquivo MD sem `---`) → skip + WARN.
- Duplicata de `name` entre arquivos → primeiro vence, segundo skip +
  WARN.
- Diretório inexistente → `[]`, sem crash.
- `materialize_skills([])` → `None`.
- `atexit` recebe um handler que aponta para o tmpdir criado (verifica
  via `atexit._exithandlers` ou injeta um `_register_cleanup` testável).

Sem teste end-to-end com `create_deep_agent` real — a biblioteca já
testa o `SkillsMiddleware`; nossa unidade de teste é o adapter (loader
+ materializer).

## 7. Documentação

- **Novo** `apps/afya-assist-agent/skills/README.md` no mesmo tom do
  `mcps/README.md`: schema table, exemplo, comportamento em erro,
  convenção `name` ↔ filename.
- README principal do app:
  - Linha nova `SKILLS_DIR` na tabela de envs.
  - Seção nova "Skills" abaixo de "MCPs externos" com exemplo e link
    pro `skills/README.md`.

## 8. Fora de escopo (YAGNI)

- `allowed-tools` no frontmatter — skills nesta versão são instrução
  pura, sem amarração de tools.
- `license` / `compatibility` / `module` — campos do Agent Skills spec
  que não agregam valor agora.
- Arquivos auxiliares ao lado do `SKILL.md` (scripts, helpers) —
  formato flat não suporta. Se aparecer demanda, migra-se para o
  formato `skills/<name>/SKILL.md` mais auxiliares.
- Reload sem restart — startup-only, igual a MCPs.
- Múltiplas pastas de skills com prioridade (user/project/team) — o
  `SkillsMiddleware` suporta, mas YAGNI no app.
- Skill como subagent dedicado — descartado no brainstorming em favor
  de progressive disclosure.
