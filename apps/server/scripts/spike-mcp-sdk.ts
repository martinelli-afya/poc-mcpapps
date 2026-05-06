// Spike: in-memory roundtrip do SDK MCP. Se isso passar em Bun, o SDK é compatível.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { z } from 'zod';

const server = new McpServer({ name: 'spike', version: '0.0.1' });

server.registerTool(
  'ping',
  {
    description: 'returns pong',
    inputSchema: { msg: z.string() },
  },
  async ({ msg }) => ({
    content: [{ type: 'text', text: `pong: ${msg}` }],
  }),
);

const [clientTransport, serverTransport] =
  InMemoryTransport.createLinkedPair();

const client = new Client({ name: 'spike-client', version: '0.0.1' });

await Promise.all([
  server.connect(serverTransport),
  client.connect(clientTransport),
]);

const tools = await client.listTools();
console.log('tools:', tools.tools.map((t) => t.name));

const result = await client.callTool({
  name: 'ping',
  arguments: { msg: 'hello bun' },
});
console.log('result:', JSON.stringify(result, null, 2));

const ok =
  tools.tools.length === 1 &&
  tools.tools[0]?.name === 'ping' &&
  Array.isArray(result.content) &&
  result.content[0]?.type === 'text' &&
  (result.content[0] as { text: string }).text === 'pong: hello bun';

console.log(ok ? 'SPIKE OK' : 'SPIKE FAILED');
process.exit(ok ? 0 : 1);
