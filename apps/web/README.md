# @mcp-forms/web

Chat UI da POC. Renderiza forms MCP via `@mcp-ui/client`.

## Dev

```
bun run dev
```

Proxy Vite encaminha `/chat` e `/mcp` para `localhost:3000` (backend).

## E2E

```
bun run test:e2e
```

Sobe backend em `MOCK_LLM=1` automaticamente, exercita 5 casos clínicos + 1 erro de servidor.
