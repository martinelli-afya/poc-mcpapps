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

````markdown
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
````

## Comportamento em erro

Todos os erros (frontmatter ausente, YAML malformado, campo faltando,
`name` regex inválido, `name`/filename mismatch, `description` >1024
chars, nome duplicado entre arquivos, falha ao escrever no tmpdir)
resultam em **skip + log WARN**. O app sobe mesmo que nenhuma skill
carregue.

`enabled: false` é **skip silencioso** (log DEBUG apenas).
