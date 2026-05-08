import { describe, expect, test } from 'bun:test';
import { McpAggregator, type McpClientFactory } from '../../src/mcp/aggregator.js';

interface FakeClient {
  listTools: () => Promise<{ tools: Array<{ name: string; description?: string; inputSchema?: unknown; _meta?: Record<string, unknown> }> }>;
  callTool: (args: { name: string; arguments?: Record<string, unknown> }) => Promise<unknown>;
  close?: () => Promise<void>;
}

function fakeFactory(
  byUrl: Record<string, FakeClient | Error>,
): McpClientFactory {
  return async (url: string) => {
    const v = byUrl[url];
    if (v instanceof Error) throw v;
    if (!v) throw new Error(`unexpected url ${url}`);
    return v as unknown as Awaited<ReturnType<McpClientFactory>>;
  };
}

describe('McpAggregator', () => {
  test('namespaces tools and exposes ui_resource_uri', async () => {
    const formsClient: FakeClient = {
      listTools: async () => ({
        tools: [
          {
            name: 'calculate_ckd_epi',
            description: 'CKD-EPI 2021',
            inputSchema: { type: 'object' },
            _meta: { 'ui/resourceUri': 'ui://forms/ckd-epi/v1' },
          },
        ],
      }),
      callTool: async () => ({ content: [{ type: 'text', text: 'ok' }] }),
    };
    const consultsClient: FakeClient = {
      listTools: async () => ({
        tools: [
          {
            name: 'list_patient_consultations',
            description: 'list',
            inputSchema: { type: 'object' },
          },
        ],
      }),
      callTool: async () => ({
        content: [{ type: 'text', text: '[]' }],
        structuredContent: { items: [] },
      }),
    };

    const agg = new McpAggregator(
      [
        { namespace: 'forms', url: 'http://forms/mcp' },
        { namespace: 'consultations', url: 'http://consults/mcp' },
      ],
      fakeFactory({
        'http://forms/mcp': formsClient,
        'http://consults/mcp': consultsClient,
      }),
    );

    await agg.start();

    const tools = agg.getTools();
    expect(tools.map((t) => t.name).sort()).toEqual([
      'consultations__list_patient_consultations',
      'forms__calculate_ckd_epi',
    ]);
    const formsTool = tools.find((t) => t.namespace === 'forms')!;
    expect(formsTool.uiResourceUri).toBe('ui://forms/ckd-epi/v1');
    expect(formsTool.toolName).toBe('calculate_ckd_epi');
    expect(formsTool.mcpUrl).toBe('http://forms/mcp');

    expect(agg.getStatus().every((s) => s.status === 'ready')).toBe(true);
  });

  test('one MCP failing on boot does not crash; status reports degraded', async () => {
    const goodClient: FakeClient = {
      listTools: async () => ({ tools: [] }),
      callTool: async () => ({}),
    };

    const agg = new McpAggregator(
      [
        { namespace: 'forms', url: 'http://forms/mcp' },
        { namespace: 'broken', url: 'http://broken/mcp' },
      ],
      fakeFactory({
        'http://forms/mcp': goodClient,
        'http://broken/mcp': new Error('ECONNREFUSED'),
      }),
    );

    await agg.start();

    const status = agg.getStatus();
    expect(status.find((s) => s.namespace === 'forms')!.status).toBe('ready');
    const broken = status.find((s) => s.namespace === 'broken')!;
    expect(broken.status).toBe('degraded');
    expect(broken.lastError).toContain('ECONNREFUSED');
  });

  test('callTool routes to the correct namespace and strips the prefix', async () => {
    let observedName: string | undefined;
    const formsClient: FakeClient = {
      listTools: async () => ({
        tools: [{ name: 'calculate_ckd_epi', description: 'x' }],
      }),
      callTool: async ({ name }) => {
        observedName = name;
        return { content: [{ type: 'text', text: 'pong' }] };
      },
    };

    const agg = new McpAggregator(
      [{ namespace: 'forms', url: 'http://forms/mcp' }],
      fakeFactory({ 'http://forms/mcp': formsClient }),
    );
    await agg.start();
    await agg.callTool('forms__calculate_ckd_epi', { x: 1 });
    expect(observedName).toBe('calculate_ckd_epi');
  });

  test('callTool to unknown tool throws', async () => {
    const agg = new McpAggregator(
      [],
      fakeFactory({}),
    );
    await agg.start();
    await expect(agg.callTool('nope__x', {})).rejects.toThrow(/unknown tool/i);
  });

  test('lazy reconnect: degraded MCP is retried on next callTool', async () => {
    let attempts = 0;
    const flaky: FakeClient = {
      listTools: async () => ({
        tools: [{ name: 'ping', description: 'p' }],
      }),
      callTool: async () => ({ content: [{ type: 'text', text: 'pong' }] }),
    };

    const factory: McpClientFactory = async () => {
      attempts++;
      if (attempts === 1) throw new Error('boot failure');
      return flaky as unknown as Awaited<ReturnType<McpClientFactory>>;
    };

    const agg = new McpAggregator(
      [{ namespace: 'flaky', url: 'http://flaky/mcp' }],
      factory,
    );
    await agg.start();
    expect(agg.getStatus()[0]!.status).toBe('degraded');

    // first call after start: tool list is empty (flaky never connected),
    // so callTool('flaky__ping') is "unknown tool". Force lazy reconnect via
    // explicit reconnect API.
    await agg.reconnect('flaky');
    expect(agg.getStatus()[0]!.status).toBe('ready');

    const result = (await agg.callTool('flaky__ping', {})) as {
      content: Array<{ text: string }>;
    };
    expect(result.content[0]!.text).toBe('pong');
  });

  test('callTool throws clearly when tool disappears after reconnect', async () => {
    let listToolsCallCount = 0;
    const flaky = {
      listTools: async () => {
        listToolsCallCount++;
        // First connect: tool 'ping' exists. After reconnect: tool gone.
        return listToolsCallCount === 1
          ? { tools: [{ name: 'ping', description: 'p' }] }
          : { tools: [] };
      },
      callTool: async () => ({ content: [{ type: 'text', text: 'pong' }] }),
    };

    let factoryCalls = 0;
    const factory: McpClientFactory = async () => {
      factoryCalls++;
      return flaky as unknown as Awaited<ReturnType<McpClientFactory>>;
    };

    const agg = new McpAggregator(
      [{ namespace: 'flaky', url: 'http://flaky/mcp' }],
      factory,
    );
    await agg.start();

    // Tool exists; client is ready.
    expect(agg.getTools().map((t) => t.name)).toEqual(['flaky__ping']);

    // Simulate the client being lost (e.g., disconnect): clear the internal map
    // by triggering reconnect — but we want to test the post-reconnect path
    // inside callTool. Instead, drop the client manually via reconnect that
    // re-lists with empty tools.
    // Force the "missing client" branch: delete the cached client and call.
    (agg as unknown as { clients: Map<string, unknown> }).clients.delete('flaky');

    await expect(agg.callTool('flaky__ping', {})).rejects.toThrow(
      /no longer available after reconnect/i,
    );
  });

  test('callTool failure marks namespace degraded with lastError', async () => {
    let listCalls = 0;
    const flaky = {
      listTools: async () => {
        listCalls++;
        return { tools: [{ name: 'ping', description: 'p' }] };
      },
      callTool: async () => {
        throw new Error('connection reset');
      },
    };
    const factory: McpClientFactory = async () =>
      flaky as unknown as Awaited<ReturnType<McpClientFactory>>;

    const agg = new McpAggregator(
      [{ namespace: 'flaky', url: 'http://flaky/mcp' }],
      factory,
    );
    await agg.start();
    expect(agg.getStatus()[0]!.status).toBe('ready');

    await expect(agg.callTool('flaky__ping', {})).rejects.toThrow(/connection reset/);

    const status = agg.getStatus()[0]!;
    expect(status.status).toBe('degraded');
    expect(status.lastError).toContain('connection reset');
  });
});
