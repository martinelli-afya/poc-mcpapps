# afya-assist-agent

A2A server em Python (Deep Agents/LangGraph) que expõe um Agent Card
(`/.well-known/agent-card.json`) e atende JSON-RPC A2A em `/`,
encaminhando perguntas ao Deep Agent rodando sobre o Databricks Model Serving.

> **Importante:** este app **não** faz parte do workspace Bun do monorepo e
> **não** sobe com `bun run dev` no root. Roda como um processo Python
> independente em `http://127.0.0.1:4004/` por default.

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
| `AGENT_HOST` | não | `127.0.0.1` | Interface de bind |
| `AGENT_PORT` | não | `4004` | Porta |
| `LOG_LEVEL` | não | `INFO` | Nível de log Python |
| `MCPS_DIR` | não | `./mcps` | Diretório onde o app procura YAMLs descrevendo MCPs externos (ver `mcps/README.md`). |
| `SKILLS_DIR` | não | `./skills` | Diretório onde o app procura MDs descrevendo skills (ver `skills/README.md`). |

## Rodar

```bash
uv run whitebook-agent
# ou equivalente:
uv run python -m whitebook_agent
```

Saída esperada:
```
INFO:whitebook_agent.server:whitebook-agent model=... listening on 127.0.0.1:4004 (A2A)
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

## Smoke test manual (A2A)

Em outro terminal, com o servidor rodando:

```bash
# 1. Agent Card (descoberta)
curl http://127.0.0.1:4004/.well-known/agent-card.json | jq
```

Esperado: JSON com `name=whitebook-agent`, `skills[0].id=consult_clinical_protocol`
e `supportedInterfaces[0].url` apontando para `http://127.0.0.1:4004/`.

```bash
# 2. Mandar uma mensagem usando o cliente Python do a2a-sdk
#    (mais robusto do que montar JSON-RPC à mão, já que o shape do
#    protobuf JSON pode variar entre versões).
uv run python -c "
import asyncio
from a2a.client import create_client
from a2a.helpers import new_text_message
from a2a.types import Role, SendMessageRequest

async def main():
    client = await create_client('http://127.0.0.1:4004/')
    # new_text_message defaults role to ROLE_AGENT — server rejects
    # incoming messages without ROLE_USER, so pass it explicitly.
    req = SendMessageRequest(
        message=new_text_message(text='olá', role=Role.ROLE_USER)
    )
    async for resp in client.send_message(req):
        if resp.HasField('task'):
            print('task.state =', resp.task.status.state)
            for art in resp.task.artifacts:
                for p in art.parts:
                    print('artifact text:', p.text)
            break
        elif resp.HasField('message'):
            for p in resp.message.parts:
                print('message text:', p.text)
            break

asyncio.run(main())
"
```

Resposta esperada: `task.state = TASK_STATE_COMPLETED` (ou
`TASK_STATE_FAILED` se credenciais Databricks forem inválidas, com o
`[error] ...` no `task.status.message`).
