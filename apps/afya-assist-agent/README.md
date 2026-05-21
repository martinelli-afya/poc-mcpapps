# afya-assist-agent

MCP server em Python (Deep Agents/LangGraph) servindo uma tool
`consult_clinical_protocol` que encaminha a pergunta a um Deep Agent
rodando sobre o Databricks Model Serving.

> **Importante:** este app **não** faz parte do workspace Bun do monorepo e
> **não** sobe com `bun run dev` no root. Roda como um processo Python
> independente em `http://127.0.0.1:4003/mcp` por default.

## Setup

Pré-requisito: `uv` instalado (`brew install uv` no macOS).

```bash
cd apps/afya-assist-agent
uv sync                # cria .venv/ e instala deps a partir do uv.lock
cp .env.example .env   # preencha DATABRICKS_BASE_URL / TOKEN / MODEL
```

## Variáveis de ambiente

| Var | Obrigatória | Default | O que é |
|---|---|---|---|
| `DATABRICKS_BASE_URL` | sim | — | URL `serving-endpoints` do workspace Databricks |
| `DATABRICKS_TOKEN` | sim | — | PAT (`dapi-...`) |
| `DATABRICKS_MODEL` | sim | — | Nome do serving endpoint a usar |
| `MCP_AGENT_HOST` | não | `127.0.0.1` | Interface de bind |
| `MCP_AGENT_PORT` | não | `4003` | Porta |
| `LOG_LEVEL` | não | `INFO` | Nível de log Python |
| `MCPS_DIR` | não | `./mcps` | Diretório onde o app procura YAMLs descrevendo MCPs externos (ver `mcps/README.md`). |
| `SKILLS_DIR` | não | `./skills` | Diretório onde o app procura MDs descrevendo skills (ver `skills/README.md`). |
| `A2A_DIR` | não | `./a2a` | Diretório onde o app procura YAMLs declarando agentes A2A externos. |
| `A2A_REQUEST_TIMEOUT_S` | não | `120` | Timeout (segundos) para Agent Card fetch e `message/send`. |

## Rodar

```bash
uv run afya-assist-agent
# ou equivalente:
uv run python -m afya_assist_agent
```

Saída esperada:
```
INFO:afya_assist_agent.server:afya-assist-agent model=databricks-claude-sonnet-4 listening on 127.0.0.1:4003/mcp
```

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

E no MCP Inspector, a tool `consult_clinical_protocol` aparecerá com
uma description listando esses domínios.

## Agentes A2A externos

Além de MCPs, o agent pode delegar para outros **agentes A2A**
(protocolo Google Agent2Agent) declarados em `a2a/`. Cada YAML
habilitado vira um subagent do Deep Agent com a tool `send_message`,
conversando com o agente remoto via JSON-RPC.

Exemplo apontando para o `whitebook-agent` local:

```yaml
# a2a/whitebook.yml
enabled: true
name: whitebook
description: |
  Agente clínico com protocolos institucionais do whitebook.
url: http://127.0.0.1:4004
```

Com isso, ao subir o app você deve ver no log:

```
loaded 1 A2A subagent(s): ['whitebook']
```

E o `tool_description` do `consult_clinical_protocol` passa a listar
o whitebook entre as capacidades. Schema completo em
[`a2a/README.md`](./a2a/README.md).

## Skills

O agent também pode ser estendido com **skills**: instruções e
workflows declarados em `.md` flat em `skills/`. Cada skill habilitada
é exposta ao Deep Agent via o `SkillsMiddleware` nativo, com
progressive disclosure (apenas nome+descrição vão pro system prompt;
o corpo é lido on-demand pelo agent quando ele decide acionar a skill).

Schema do frontmatter e exemplo: [`skills/README.md`](./skills/README.md).

Exemplo mínimo:

````markdown
---
enabled: true
name: triagem-clinica
description: Quando o usuário descreve sintomas, organize por sistema.
---

# Triagem clínica
...
````

No log do startup você deve ver:

```
loaded 1 skill(s): ['triagem-clinica']
```

## Testes

```bash
uv run pytest -v
uv run ruff check src tests
```

## Smoke test manual (via MCP Inspector)

Em outro terminal, com o servidor rodando:

```bash
npx @modelcontextprotocol/inspector http://127.0.0.1:4003/mcp
```

No Inspector:

1. **Tools → List** → deve aparecer `consult_clinical_protocol`.
2. **Tools → Call `consult_clinical_protocol`** com `{ "query": "olá" }`.
3. Se as credenciais Databricks forem válidas → texto real do modelo.
4. Se forem inválidas → string começando com `[error] ...` (servidor **não** cai).
