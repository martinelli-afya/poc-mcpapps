# Afya Assist Agent — MCPs externos como subagents via YAML

**Status:** aprovado (brainstorming)
**Data:** 2026-05-18
**Escopo:** dar ao `apps/afya-assist-agent` a capacidade de conhecer e
chamar MCPs externos. Cada MCP é descrito por um arquivo YAML em
`apps/afya-assist-agent/mcps/`. No startup, cada YAML válido e habilitado
vira um subagent do Deep Agent com as tools daquele MCP. O orquestrador
do Deep Agent decide em runtime quando delegar a esses subagents.

Spec antecedente:
[2026-05-18-afya-assist-agent-design.md](./2026-05-18-afya-assist-agent-design.md).

## 1. Contexto

Hoje `apps/afya-assist-agent` é um servidor MCP em Python (FastMCP) com
um Deep Agent rodando sobre Databricks Model Serving. O agent tem zero
tools custom e zero subagents — só as built-ins do Deep Agents
(planning, virtual file system).

Queremos que o agent passe a conhecer MCPs externos (a começar pelos
MCP Apps internos do monorepo: `mcp-forms`, `mcp-consultations`), com
duas restrições explícitas:

- **Configuração 100% declarativa:** adicionar um MCP novo é criar um
  arquivo `.yml`. Sem mexer em código.
- **Execução via subagents do Deep Agent:** a chamada de tools de um MCP
  acontece dentro de um subagent dedicado, não no agent principal.

## 2. Decisões já tomadas (no brainstorming)

| Eixo | Decisão | Justificativa |
|---|---|---|
| Mapeamento | 1 YAML = 1 MCP = 1 subagent | O nº de subagents é determinado em runtime pelo orquestrador (que chama o `task` tool quando quer delegar); a declaração estática é 1-pra-1 com o YAML. |
| Transportes | Só streamable-http | Match com os MCPs TS do monorepo e com o próprio afya-assist-agent. YAGNI para stdio/SSE. |
| Schema YAML | Médio (com `prompt` customizável) | Equilíbrio entre poder e simplicidade. Filtro de tools e timeout ficam fora desta versão. |
| Localização | `apps/afya-assist-agent/mcps/*.yml` (commitado) | Drop de arquivo. Sem env var para path. |
| Ativação | Campo `enabled` (boolean) **obrigatório** | "Só existir o arquivo não é motivo de ativar" — ativação é intencional. Permite desligar um MCP sem apagar o arquivo. |
| Resiliência no startup | Skip + log para todas as falhas | App nunca cai por causa de config errada ou MCP offline. Estado mínimo (zero subagents) é válido. |
| Lib | `langchain-mcp-adapters` (`MultiServerMCPClient`) | Oficial LangChain, transporte/sessão fora do nosso código, schemas MCP→LangChain automáticos. |
| Hot-reload | Não | Restart do processo. YAGNI. |
| Visibilidade externa | Tool MCP única `ask_agent` com **description composta dinamicamente** a partir dos YAMLs carregados | Mantém o contrato "uma porta de entrada, dispatch interno via subagents". Cliente upstream lê a description e sabe que domínios este agent cobre. |

## 3. Arquitetura

```
apps/afya-assist-agent/
├── mcps/                                 ← NOVO (commitado)
│   ├── README.md                         ← formato + exemplo
│   └── *.yml                             ← um por MCP
├── pyproject.toml                        ← MODIFICADO: + langchain-mcp-adapters, + pyyaml
└── src/afya_assist_agent/
    ├── config.py                         ← MODIFICADO: ganha mcps_dir
    ├── mcps.py                           ← NOVO: load + validate + build subagents
    ├── agent.py                          ← MODIFICADO: aceita subagents=
    └── server.py                         ← MODIFICADO: orquestra config→mcps→agent
```

**Boundary:** `mcps.py` é o único módulo que conhece YAML, `MultiServerMCPClient`
e o formato de subagent dict. `agent.py` continua só "Deep Agent + subagents
opcionais". `server.py` continua só "FastMCP + tool ask_agent".

**Fluxo no startup:**

```
main()
 ├─ load_settings()                        → Settings (Databricks + mcps_dir)
 ├─ build_llm(settings)                    → ChatOpenAI
 ├─ load_mcp_specs(mcps_dir)               → list[McpSpec]    (síncrono, só disco)
 ├─ build_mcp_subagents(specs)             → list[dict]       (async, conecta MCPs)
 ├─ build_ask_agent_description(subagents) → str              (descreve as capacidades atuais)
 ├─ build_agent(llm, subagents)            → Deep Agent
 └─ FastMCP.run(...)  (a tool ask_agent recebe a description composta)
```

**Decisão de eagerness:** a carga inicial é eager porque a declaração de
subagent do Deep Agents exige a lista de tools no construtor. A conexão
real ao MCP por chamada é gerida pelo `MultiServerMCPClient` (conexões
transientes por invocação).

## 4. Schema YAML

Localização: `apps/afya-assist-agent/mcps/<qualquer-nome>.yml` (também
aceita `.yaml`).

| Campo | Tipo | Obrig. | Descrição |
|---|---|---|---|
| `enabled` | boolean | sim | Se `false`, o arquivo é ignorado (debug log). Para ativar, precisa ser explicitamente `true`. Sem default. |
| `name` | string | sim | Identificador único. Regra: `^[a-z0-9][a-z0-9_-]*$`. Vira `name` do subagent. |
| `description` | string | sim | Frase em PT-BR explicando ao orquestrador quando chamar este subagent. Vira `description` do subagent dict. |
| `url` | string | sim | URL do endpoint MCP (streamable-http). Ex.: `http://127.0.0.1:3001/mcp`. |
| `prompt` | string (multi-line) | não | System prompt do subagent. Se omitido, usa template default. |
| `headers` | map[string,string] | não | Headers HTTP. Valores suportam `${ENV_VAR}`. |

**Expansão de envs:** apenas em valores de `headers`. `${VAR}` →
`os.environ["VAR"]`. Sem fallback (`${VAR:-x}` não suportado). Env
ausente → skip do spec inteiro com warn.

**Template default de `prompt`:**

```
Você é o subagent "{name}". {description}

Use as tools disponíveis para responder o pedido do orquestrador. Seja
conciso e devolva o resultado pronto para ele consolidar.
```

**Exemplo concreto** (`apps/afya-assist-agent/mcps/mcp-forms.yml`):

```yaml
enabled: true
name: mcp-forms
description: |
  MCP que conhece formulários clínicos (CKD-EPI etc.) e permite obter
  o esquema do form e calcular resultados. Use quando o usuário pedir
  cálculo clínico ou estrutura de formulário.
url: http://127.0.0.1:3001/mcp
# prompt opcional, omitido aqui → usa template default
# headers opcional, omitido aqui (mcp-forms hoje não pede auth)
```

## 4.1 Description dinâmica da tool MCP externa

O afya-assist-agent expõe ao mundo externo **uma única tool MCP**:
`ask_agent(query: str) -> str`. A `description` dessa tool é composta no
startup a partir das descriptions dos subagents efetivamente carregados,
para que um cliente upstream (Inspector, `apps/chat`, outro LLM) veja no
`tools/list` quais domínios o agent cobre — sem precisar fazer uma tool
extra de descoberta.

**Formato (≥1 subagent carregado):**

```
Envia uma pergunta para o Afya Assist Agent. O agent decide internamente
qual capacidade acionar; chame para qualquer pedido que caia em um dos
domínios abaixo.

Capacidades disponíveis:

## {subagent.name}
{subagent.description}

## {outro subagent.name}
{outro subagent.description}
```

Cada bloco `## name + description` é construído iterando a lista de
subagents que sobreviveram ao `build_mcp_subagents`. A description vem
do YAML, com `.strip()`.

**Formato (0 subagents carregados):**

```
Envia uma pergunta para o Afya Assist Agent.
```

(Idêntica à description estática atual — preserva comportamento
existente quando `mcps/` está vazio ou tudo falhou.)

## 5. Componentes

### 5.1 `config.py` (alteração)

Acrescenta um campo a `Settings`:

```python
@dataclass(frozen=True)
class Settings:
    # ... campos existentes ...
    mcps_dir: Path
```

`load_settings()` resolve `mcps_dir` a partir da env opcional `MCPS_DIR`.
Default: `<app_root>/mcps` (mesmo padrão de `_APP_ENV_FILE`). Diretório
ausente é tratado como vazio em `load_mcp_specs`, não é erro.

### 5.2 `mcps.py` (novo)

```python
@dataclass(frozen=True)
class McpSpec:
    """Validada e pronta para uso. `headers` já com envs expandidos."""
    name: str
    description: str
    url: str
    prompt: str | None
    headers: dict[str, str]


def load_mcp_specs(mcps_dir: Path) -> list[McpSpec]:
    """Scan + parse + validate. Skip+log em cada erro. Nunca raise."""


async def build_mcp_subagents(specs: list[McpSpec]) -> list[dict]:
    """Conecta nos MCPs via MultiServerMCPClient, lista tools, monta
    dicts de subagent prontos para create_deep_agent(subagents=...).

    Para cada spec:
      - sucesso (tools listadas) → dict {name, description, system_prompt, tools}
      - falha (timeout, 4xx, 5xx, 0 tools) → log warn + skip
    """


def _default_prompt(name: str, description: str) -> str:
    """Template do system_prompt quando spec.prompt é None."""


def _expand_env(value: str) -> str | None:
    """Expande ${VAR}. Retorna None se alguma var não existir
    (sinaliza que o spec inteiro deve ser pulado)."""


def build_ask_agent_description(subagents: list[dict]) -> str:
    """Compõe a description externa da tool MCP `ask_agent` a partir dos
    subagents efetivamente carregados (ver §4.1). Quando a lista está vazia,
    devolve a description estática mínima."""
```

`load_mcp_specs` é síncrono. `build_mcp_subagents` é async.

### 5.3 `agent.py` (alteração)

```python
def build_agent(llm, subagents: list[dict] | None = None):
    return create_deep_agent(
        model=llm,
        system_prompt=INSTRUCTIONS,
        subagents=subagents or [],
    )
```

`INSTRUCTIONS` ganha uma frase mencionando que pode haver subagents
disponíveis e que ele deve delegar via a tool `task` quando relevante.
Deep Agents já injeta a descrição dos subagents no contexto — não
enumeramos manualmente.

### 5.4 `server.py` (alteração)

`main()` cresce três linhas:

```python
def main() -> None:
    settings = load_settings()
    logging.basicConfig(level=settings.log_level)
    llm = build_llm(settings)

    specs = load_mcp_specs(settings.mcps_dir)
    subagents = asyncio.run(build_mcp_subagents(specs))
    logger.info("loaded %d MCP subagent(s): %s",
                len(subagents), [s["name"] for s in subagents])

    tool_description = build_ask_agent_description(subagents)
    agent = build_agent(llm, subagents=subagents)
    mcp = create_mcp_server(
        agent,
        host=settings.host,
        port=settings.port,
        tool_description=tool_description,
    )
    # ... resto igual
```

`create_mcp_server` ganha o parâmetro `tool_description: str` e o repassa
para o decorator: `@mcp.tool(description=tool_description)`. O docstring
da função `ask_agent` deixa de ser a fonte da description.

### 5.5 `pyproject.toml`

Acrescenta dependências de runtime:

- `langchain-mcp-adapters`
- `pyyaml`

Versões exatas fixadas no plano (último patch das majors atuais).

### 5.6 `mcps/README.md`

Curto (~30 linhas): explica os campos, mostra um exemplo, lembra que
`enabled: true` é obrigatório.

## 6. Tratamento de erros

| Camada | Erro | Comportamento | Log level |
|---|---|---|---|
| `load_settings()` | `MCPS_DIR` setado mas inválido | Resolve mesmo assim (Path não valida existência). | — |
| `load_mcp_specs()` | diretório `mcps/` ausente ou vazio | Retorna `[]`. App sobe sem subagents. | INFO |
| `load_mcp_specs()` | YAML não-parsável | Skip esse arquivo. | WARN |
| `load_mcp_specs()` | `enabled` faltando/não-bool | Skip. | WARN |
| `load_mcp_specs()` | `enabled: false` | Skip. | DEBUG |
| `load_mcp_specs()` | `name`/`description`/`url` faltando | Skip. | WARN |
| `load_mcp_specs()` | `name` formato inválido | Skip. | WARN |
| `load_mcp_specs()` | `name` duplicado | Mantém o primeiro carregado (ordem alfabética); skip os outros. | WARN |
| `load_mcp_specs()` | `${ENV_VAR}` sem env definida | Skip o spec inteiro. | WARN |
| `build_mcp_subagents()` | MCP inalcançável / timeout / 4xx / 5xx | Skip esse MCP. | WARN |
| `build_mcp_subagents()` | MCP responde mas com 0 tools | Skip esse MCP (subagent sem tools é inútil). | WARN |
| `ask_agent` (runtime) | erro durante delegação a subagent | Já tratado em `_ask_agent`: string `[error] ...`. | EXCEPTION |

**Princípio:** nenhum erro de config ou de MCP externo derruba o app.
Estado degradado (zero subagents) é válido e preserva o comportamento
atual do serviço.

**Timeouts:** V1 usa o default do `MultiServerMCPClient`. Customização
por MCP fica como follow-up.

## 7. Testes

Filosofia mantida do spec antecedente: testar o que pode quebrar de
forma não óbvia. Sem I/O real contra MCP externo.

### 7.1 `tests/test_mcps.py` (novo — bulk do trabalho)

| Teste | Verifica | Mocking |
|---|---|---|
| `test_load_specs_empty_dir` | dir ausente/vazio → `[]` | `tmp_path` |
| `test_load_specs_valid_minimal` | YAML válido sem `prompt`/`headers` → 1 `McpSpec` | `tmp_path` |
| `test_load_specs_valid_full` | YAML com todos os campos → fields populados corretamente | `tmp_path` |
| `test_load_specs_skips_disabled` | `enabled: false` → 0 specs | `tmp_path` |
| `test_load_specs_skips_missing_enabled` | sem `enabled` → 0 specs + WARN no log | `tmp_path` + `caplog` |
| `test_load_specs_skips_malformed_yaml` | YAML quebrado → skip, app não cai | `tmp_path` |
| `test_load_specs_skips_missing_required_field` | sem `url` → skip | `tmp_path` |
| `test_load_specs_skips_invalid_name` | `name: "Has Space"` → skip | `tmp_path` |
| `test_load_specs_skips_duplicate_name` | dois arquivos com mesmo name → 1 carrega, outro skip | `tmp_path` |
| `test_load_specs_expands_env_vars` | `${TOKEN}` em header → valor real | `monkeypatch.setenv` |
| `test_load_specs_skips_when_env_missing` | `${MISSING}` → skip + WARN | `tmp_path` |
| `test_load_specs_invalid_yaml_field_types` | `enabled: "true"` (string) → skip | `tmp_path` |
| `test_default_prompt_uses_name_and_description` | template default substitui placeholders | unit puro |
| `test_build_subagents_returns_subagent_dicts` | specs válidos + mock client → dicts com keys corretas | mock `MultiServerMCPClient` |
| `test_build_subagents_skips_unreachable` | `get_tools` raise → skip esse, retorna os outros | mock |
| `test_build_subagents_skips_empty_tools` | `get_tools` devolve `[]` → skip | mock |
| `test_build_subagents_uses_custom_prompt_when_set` | `prompt` no spec → vai em `system_prompt` | mock |
| `test_build_subagents_uses_default_when_no_prompt` | sem prompt → template default | mock |
| `test_build_ask_agent_description_empty` | `[]` → string mínima estática (igual à de hoje) | unit puro |
| `test_build_ask_agent_description_one_subagent` | 1 subagent → header + 1 bloco `## name` com description | unit puro |
| `test_build_ask_agent_description_multiple` | N subagents → N blocos na ordem em que aparecem | unit puro |
| `test_build_ask_agent_description_strips_whitespace` | description com `\n\n` no fim do YAML → vai sem trailing whitespace | unit puro |

### 7.2 `tests/test_agent.py` (novo, pequeno)

| Teste | Verifica |
|---|---|
| `test_build_agent_passes_subagents` | `build_agent(llm, subagents=[...])` repassa para `create_deep_agent` |
| `test_build_agent_default_no_subagents` | `build_agent(llm)` chama `create_deep_agent` com `subagents=[]` |

Mock em `deepagents.create_deep_agent` via `monkeypatch.setattr`.

### 7.3 `tests/test_server.py` (acréscimo)

| Teste | Verifica |
|---|---|
| `test_create_mcp_server_uses_tool_description` | `create_mcp_server(..., tool_description="X")` faz o `tools/list` do FastMCP devolver `description == "X"` para `ask_agent` |

### 7.4 `tests/test_config.py` (acréscimo)

| Teste | Verifica |
|---|---|
| `test_mcps_dir_default` | sem `MCPS_DIR` → `Settings.mcps_dir` aponta para `<app>/mcps` |
| `test_mcps_dir_override` | `MCPS_DIR=/tmp/x` → `Settings.mcps_dir == Path("/tmp/x")` |

### 7.5 Não testado (deliberado)

- Chamada real à `MultiServerMCPClient.get_tools` (cobertura da lib).
- Conexão TCP real a um MCP (responsabilidade da lib + I/O caro).
- `create_deep_agent` em si (chamada direta — teste seria tautológico).
- `server.py::main()` (integração; smoke test manual já cobre).

## 8. Smoke test manual (vai no README do app)

Cenário realista usando os MCP Apps internos do monorepo.

1. Subir os MCP Apps internos: `bun run dev` no root (ou os workers que
   interessam).
2. Criar dois YAMLs no `apps/afya-assist-agent/mcps/`:

   ```yaml
   # mcp-forms.yml
   enabled: true
   name: mcp-forms
   description: |
     MCP que conhece formulários clínicos (CKD-EPI etc.) e permite
     obter o esquema do form e calcular resultados. Use quando o
     usuário pedir cálculo clínico ou estrutura de formulário.
   url: http://127.0.0.1:3001/mcp
   ```

   ```yaml
   # mcp-consultations.yml
   enabled: true
   name: mcp-consultations
   description: |
     MCP que lista consultas de pacientes e expõe detalhes de uma
     consulta específica. Use quando o usuário pedir histórico
     clínico ou detalhes de atendimento.
   url: http://127.0.0.1:3002/mcp
   ```

3. `uv run afya-assist-agent` — log deve conter
   `loaded 2 MCP subagent(s): ['mcp-consultations', 'mcp-forms']`.
4. No MCP Inspector apontado para `http://127.0.0.1:4003/mcp`, chamar
   `ask_agent` com `{"query":"liste os formulários disponíveis"}` →
   resposta deve trazer dado real do `mcp-forms`.
5. Setar `enabled: false` em `mcp-forms.yml`, restart → log conta 1
   subagent; mesma query agora pode cair só no Deep Agent base ou no
   subagent `mcp-consultations`.
6. Apontar um YAML para uma URL morta, restart → log WARN para esse
   MCP; outros sobem normalmente; servidor responde.

## 9. Fora de escopo (follow-ups conhecidos)

- Hot-reload de YAML sem restart.
- Filtro de tools por nome (allowlist/denylist por MCP).
- Timeout configurável por MCP no YAML.
- Substituição de env com default (`${VAR:-fallback}`).
- Suporte a stdio / SSE.
- Health check periódico de MCPs (reconectar se cair em runtime).
- Métricas (quantas vezes cada subagent foi invocado).
- Token/auth para os MCP Apps internos (hoje não exigem).

## 10. Critérios de pronto

- `uv sync` instala `langchain-mcp-adapters` + `pyyaml` sem erro.
- `uv run pytest` passa (incluindo novos testes).
- `uv run ruff check` passa.
- Com `mcps/` vazio: app sobe igual ao estado atual (zero regressão).
- Com `mcps/mcp-forms.yml` (enabled, apontando para `mcp-forms`
  rodando): log conta 1 subagent; `ask_agent` consegue puxar dado real
  do `mcp-forms`.
- Com `enabled: false`: log conta 0 subagents, sem WARN (skip
  silencioso esperado).
- Com YAML quebrado ou MCP offline: app sobe, log WARN nominal, segue
  funcionando.
- No MCP Inspector, `tools/list` mostra `ask_agent` com **description
  composta** listando cada subagent carregado (§4.1). Quando 0
  subagents, mostra a description estática mínima.
- `mcps/README.md` explica o formato e mostra exemplo.
