# @mcp-forms/server

Backend MCP + chat orchestrator. Expõe:

- `GET /health` — liveness
- `POST /mcp` — JSON-RPC MCP (tools/resources)
- `POST /chat` — orquestrador LLM (via Databricks)

## Dev

```
cp .env.example .env  # editar DATABRICKS_TOKEN, DATABRICKS_BASE_URL, DATABRICKS_MODEL
bun run dev
```

## Testes

```
bun test
```

## Tools registradas

- `calculate_ckd_epi` (com `_meta.ui.resourceUri = ui://forms/ckd-epi/v1`)

## Resources registrados

- `ui://forms/ckd-epi/v1` (placeholder até o Plano B substituir pelo bundle real)

## Observações

- O bridge Elysia ↔ StreamableHTTPServerTransport é stateless por request.
- Auditoria em NDJSON em `audit-logs/audit.ndjson` por padrão.
