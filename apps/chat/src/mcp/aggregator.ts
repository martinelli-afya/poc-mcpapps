import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { McpEndpointConfig } from './endpoints-config.js';

export interface AggregatedTool {
  name: string;
  toolName: string;
  namespace: string;
  mcpUrl: string;
  description: string;
  inputSchema: unknown;
  uiResourceUri?: string;
}

export interface McpStatus {
  namespace: string;
  url: string;
  status: 'ready' | 'degraded';
  lastError?: string;
}

export type McpClientFactory = (url: string) => Promise<Client>;

export const defaultClientFactory: McpClientFactory = async (url) => {
  const client = new Client({ name: 'mcp-forms-chat', version: '0.1.0' });
  const transport = new StreamableHTTPClientTransport(new URL(url));
  await client.connect(transport);
  return client;
};

function extractUiResourceUri(meta: unknown): string | undefined {
  if (!meta || typeof meta !== 'object') return undefined;
  const m = meta as Record<string, unknown>;
  const flat = m['ui/resourceUri'];
  if (typeof flat === 'string') return flat;
  const ui = m.ui;
  if (ui && typeof ui === 'object') {
    const r = (ui as Record<string, unknown>).resourceUri;
    if (typeof r === 'string') return r;
  }
  return undefined;
}

export class McpAggregator {
  private clients = new Map<string, Client>();
  private status = new Map<string, McpStatus>();
  private tools: AggregatedTool[] = [];

  constructor(
    private endpoints: McpEndpointConfig[],
    private factory: McpClientFactory = defaultClientFactory,
  ) {
    for (const ep of endpoints) {
      this.status.set(ep.namespace, {
        namespace: ep.namespace,
        url: ep.url,
        status: 'degraded',
      });
    }
  }

  async start(): Promise<void> {
    await Promise.allSettled(
      this.endpoints.map((ep) => this.connectAndList(ep)),
    );
  }

  async reconnect(namespace: string): Promise<void> {
    const ep = this.endpoints.find((e) => e.namespace === namespace);
    if (!ep) throw new Error(`Unknown namespace: ${namespace}`);
    this.tools = this.tools.filter((t) => t.namespace !== namespace);
    await this.connectAndList(ep);
  }

  private async connectAndList(ep: McpEndpointConfig): Promise<void> {
    try {
      const client = await this.factory(ep.url);
      const list = (await client.listTools()) as {
        tools: Array<{
          name: string;
          description?: string;
          inputSchema?: unknown;
          _meta?: Record<string, unknown>;
        }>;
      };
      this.clients.set(ep.namespace, client);
      this.status.set(ep.namespace, {
        namespace: ep.namespace,
        url: ep.url,
        status: 'ready',
      });
      for (const t of list.tools) {
        this.tools.push({
          name: `${ep.namespace}__${t.name}`,
          toolName: t.name,
          namespace: ep.namespace,
          mcpUrl: ep.url,
          description: t.description ?? '',
          inputSchema: t.inputSchema ?? { type: 'object', properties: {} },
          uiResourceUri: extractUiResourceUri(t._meta),
        });
      }
    } catch (err) {
      this.status.set(ep.namespace, {
        namespace: ep.namespace,
        url: ep.url,
        status: 'degraded',
        lastError: err instanceof Error ? err.message : String(err),
      });
    }
  }

  getTools(): AggregatedTool[] {
    return [...this.tools];
  }

  getStatus(): McpStatus[] {
    return [...this.status.values()];
  }

  async callTool(
    prefixedName: string,
    args: Record<string, unknown>,
  ): Promise<unknown> {
    let tool = this.tools.find((t) => t.name === prefixedName);
    if (!tool) throw new Error(`Unknown tool: ${prefixedName}`);

    let client = this.clients.get(tool.namespace);
    if (!client) {
      await this.reconnect(tool.namespace);
      client = this.clients.get(tool.namespace);
      if (!client) {
        throw new Error(`MCP unavailable: ${tool.namespace}`);
      }
      // Tool list may have changed during reconnect — re-look up.
      tool = this.tools.find((t) => t.name === prefixedName);
      if (!tool) {
        throw new Error(`Tool no longer available after reconnect: ${prefixedName}`);
      }
    }

    try {
      return await client.callTool({
        name: tool.toolName,
        arguments: args,
      });
    } catch (err) {
      this.clients.delete(tool.namespace);
      this.status.set(tool.namespace, {
        namespace: tool.namespace,
        url: tool.mcpUrl,
        status: 'degraded',
        lastError: err instanceof Error ? err.message : String(err),
      });
      throw err;
    }
  }
}
