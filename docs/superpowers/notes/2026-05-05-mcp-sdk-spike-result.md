# MCP SDK Spike Result (2026-05-06)

**Outcome:** ✅ SPIKE OK

In-memory roundtrip via `@modelcontextprotocol/sdk` works on Bun 1.3.10:
- `McpServer.registerTool` and `Client.callTool` round-trip cleanly via `InMemoryTransport.createLinkedPair()`.
- Subpath imports (`@modelcontextprotocol/sdk/server/mcp.js`, `/client/index.js`, `/inMemory.js`) all resolve.

**Decision:** proceed with Plano A normally. The Plan B fallback (JSON-RPC manual sobre Elysia) is NOT needed.

**Versions:**
- Bun: 1.3.10
- @modelcontextprotocol/sdk: 1.29.0
