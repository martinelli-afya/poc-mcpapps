# Arquitetura — mcp-forms

Documentação viva da arquitetura do projeto. Para histórico de decisões
e specs, ver `docs/superpowers/`.

O projeto é uma POC de **MCP Apps com router**: um MCP Root (`apps/chat`)
identifica a intenção do prompt e roteia para o MCP App mais adequado
(`apps/mcp-forms` para formulários ricos, `apps/mcp-consultations` para
dados de consulta). LLM consumido via Databricks Model Serving (OpenAI-compat).

## Por onde começar

| Arquivo | Quando ler |
|---|---|
| [01-overview.md](./01-overview.md) | Primeira leitura: visão geral, glossário, stack |
| [02-mcp-router.md](./02-mcp-router.md) | Quero entender como o `apps/chat` agrega tools e orquestra o LLM |
| [03-mcp-app.md](./03-mcp-app.md) | Quero entender a anatomia de um MCP App existente |
| [04-adding-mcp-app.md](./04-adding-mcp-app.md) | Vou adicionar um novo MCP App ao router |
| [05-best-practices.md](./05-best-practices.md) | Padrões adotados, gap-table vs. `mcp-builder`, decisões |

## Convenções desta documentação

- Citações `arquivo:linha` apontam para a fonte da verdade — se quebrarem, atualize ou remova
- Snippets ≤ 15 linhas ilustram shape, não substituem o código
- Diagramas em mermaid (GitHub renderiza nativamente)
