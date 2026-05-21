# A2A agents externos

Cada `.yml` / `.yaml` enabled vira um **subagent** do Deep Agent com
uma única tool `send_message`, conectado ao agente A2A remoto via
JSON-RPC `message/send`. Schema espelha o de `mcps/`.

## Schema

| Campo | Obrigatório | Tipo | Descrição |
|---|---|---|---|
| `enabled` | sim | bool | Se `false`, o spec é ignorado. |
| `name` | sim | string `^[a-z0-9][a-z0-9_-]*$` | Identificador do subagent. Nomes duplicados são skipados (1º vence). |
| `description` | sim | string não-vazia | Aparece no `tool_description` do `consult_clinical_protocol` e no system prompt do subagent. |
| `url` | sim | string não-vazia | Base URL do agente A2A (sem `/.well-known/...`). |
| `prompt` | não | string | System prompt do subagent. Default usa name+description+skills do Agent Card. |
| `headers` | não | mapping[str,str] | Headers extras (auth etc.). `${VAR}` é expandido a partir do ambiente; var faltando faz o spec inteiro ser skipado. |

## Comportamento de erro

| Situação | Resultado |
|---|---|
| Pasta `a2a/` inexistente | log INFO, lista vazia |
| YAML malformado / campo faltando | skip+log WARNING |
| `${VAR}` não definida em `headers` | skip+log WARNING |
| Nome duplicado | skip+log WARNING (1º vence) |
| Agente remoto unreachable no startup | skip+log WARNING (agent sobe sem este subagent) |
| Falha em runtime no `send_message` | tool retorna `[error] Type: msg` (orquestrador vê texto, não crasha) |

## Exemplo

Veja [`whitebook.yml`](./whitebook.yml).
