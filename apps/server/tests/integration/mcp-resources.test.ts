import { describe, expect, test, beforeAll, afterAll } from 'bun:test';
import { Elysia } from 'elysia';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { buildMcpServer } from '../../src/mcp/server.js';
import { mountMcpRoute } from '../../src/mcp/transport.js';

const PORT = 3568;
let listening: ReturnType<Elysia['listen']>;

beforeAll(async () => {
  const audit = { write: async () => {}, flush: async () => {} };
  const mcp = await buildMcpServer({ audit });
  const app = new Elysia();
  await mountMcpRoute(app, mcp);
  listening = app.listen(PORT);
});

afterAll(async () => {
  await listening.stop?.();
});

describe('resource ui://forms/ckd-epi/v1', () => {
  test('é listado em resources/list', async () => {
    const transport = new StreamableHTTPClientTransport(
      new URL(`http://localhost:${PORT}/mcp`),
    );
    const client = new Client({ name: 't', version: '0.0.1' });
    await client.connect(transport);
    const list = await client.listResources();
    expect(list.resources.map((r) => r.uri)).toContain('ui://forms/ckd-epi/v1');
    await client.close();
  });

  test('resources/read retorna HTML do form', async () => {
    const transport = new StreamableHTTPClientTransport(
      new URL(`http://localhost:${PORT}/mcp`),
    );
    const client = new Client({ name: 't', version: '0.0.1' });
    await client.connect(transport);
    const r = await client.readResource({ uri: 'ui://forms/ckd-epi/v1' });
    expect(r.contents.length).toBeGreaterThan(0);
    const c = r.contents[0]!;
    expect(c.uri).toBe('ui://forms/ckd-epi/v1');
    expect(c.mimeType).toBe('text/html');
    if (!('text' in c)) throw new Error('Expected text content, got blob');
    expect(typeof c.text).toBe('string');
    expect(c.text).toContain('CKD-EPI');
    expect(c.text).toContain('<!DOCTYPE html>');
    // Bundle real tem o root div do React
    expect(c.text).toContain('id="root"');
    await client.close();
  });
});
