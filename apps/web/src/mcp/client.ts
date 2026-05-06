import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { env } from '../env.js';

let cached: Promise<Client> | null = null;

export function getMcpClient(): Promise<Client> {
  if (!cached) {
    cached = (async () => {
      const url = new URL(env.mcpUrl, window.location.origin);
      const transport = new StreamableHTTPClientTransport(url);
      const client = new Client({ name: 'mcp-forms-web', version: '0.1.0' });
      await client.connect(transport);
      return client;
    })();
  }
  return cached;
}
