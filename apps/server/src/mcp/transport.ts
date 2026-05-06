import type { Elysia } from 'elysia';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';

/**
 * Mounts the MCP Streamable HTTP endpoint at POST /mcp on the given Elysia app.
 *
 * SDK 1.29 ships a native Web Standard transport
 * (`WebStandardStreamableHTTPServerTransport`) that consumes a `Request` and
 * returns a `Response`, which is exactly what Elysia/Bun deliver. This means we
 * do NOT need to bridge Node `IncomingMessage`/`ServerResponse` at all.
 *
 * POC choice: stateless mode (`sessionIdGenerator: undefined`) with
 * `enableJsonResponse: true` so synchronous tool calls return a single JSON
 * response instead of an SSE stream. The transport enforces "one request per
 * stateless transport instance" — so we create a fresh transport per HTTP
 * request and close it afterwards.
 */
// Return type is intentionally inferred: Elysia widens its instance type with each
// chained `.post`/`.get`, so an explicit `Promise<Elysia>` collides with the wider
// instance. Same pattern as `registerRoutes` in src/http/routes.ts.
export async function mountMcpRoute(app: Elysia, mcp: McpServer) {
  return app.post('/mcp', async ({ request }) => {
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });

    try {
      await mcp.connect(transport);
      const response = await transport.handleRequest(request);
      return response;
    } finally {
      await transport.close().catch(() => {
        /* ignore close errors on stateless POC transport */
      });
    }
  });
}
