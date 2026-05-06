import { describe, expect, test, beforeAll, afterAll } from 'bun:test';
import { Elysia } from 'elysia';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { z } from 'zod';
import { mountMcpRoute } from '../../src/mcp/transport.js';

let server: ReturnType<Elysia['listen']>;
const PORT = 3567;

beforeAll(async () => {
  const mcp = new McpServer({ name: 'test', version: '0.0.1' });
  mcp.registerTool(
    'echo',
    { description: 'echo', inputSchema: { msg: z.string() } },
    async ({ msg }) => ({ content: [{ type: 'text', text: msg }] }),
  );

  const app = new Elysia();
  await mountMcpRoute(app, mcp);
  server = app.listen(PORT);
});

afterAll(async () => {
  await server.stop?.();
});

describe('mountMcpRoute', () => {
  test('cliente SDK consegue listar e chamar tools via HTTP', async () => {
    const transport = new StreamableHTTPClientTransport(
      new URL(`http://localhost:${PORT}/mcp`),
    );
    const client = new Client({ name: 'test-client', version: '0.0.1' });
    await client.connect(transport);

    const tools = await client.listTools();
    expect(tools.tools.map((t) => t.name)).toContain('echo');

    const result = await client.callTool({
      name: 'echo',
      arguments: { msg: 'hello' },
    });
    const first = (result.content as Array<{ type: string; text?: string }>)[0];
    expect(first?.type).toBe('text');
    expect((first as { text: string }).text).toBe('hello');

    await client.close();
  });
});
