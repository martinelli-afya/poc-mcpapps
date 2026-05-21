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
| `description` | string | sim | Frase em PT-BR explicando ao orquestrador *quando* chamar este subagent. Aparece na description da tool `consult_clinical_protocol` visível ao cliente upstream. |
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
