import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { registerCkdEpiFormResource } from './resources/ckd-epi-form.js';

export async function buildMcpServer(): Promise<McpServer> {
  const server = new McpServer({
    name: 'mcp-forms',
    version: '0.1.0',
  });
  await registerCkdEpiFormResource(server);
  return server;
}
