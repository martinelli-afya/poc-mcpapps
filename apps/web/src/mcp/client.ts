import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const cache = new Map<string, Promise<Client>>();

export function getMcpClient(rawUrl: string): Promise<Client> {
  const url = new URL(rawUrl, window.location.origin).toString();
  let promise = cache.get(url);
  if (!promise) {
    promise = (async () => {
      const transport = new StreamableHTTPClientTransport(new URL(url));
      const client = new Client({
        name: 'mcp-forms-web',
        version: '0.1.0',
      });
      await client.connect(transport);
      return client;
    })();
    cache.set(url, promise);
  }
  return promise;
}
