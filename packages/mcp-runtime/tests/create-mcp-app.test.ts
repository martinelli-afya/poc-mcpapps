import { describe, expect, test } from 'bun:test';
import { createMcpApp } from '../src/app/create-mcp-app.js';

describe('createMcpApp', () => {
  test('GET /health returns ok', async () => {
    const app = await createMcpApp({
      name: 'test',
      version: '0.0.0',
    });
    const res = await app.handle(new Request('http://localhost/health'));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });

  test('POST /mcp tools/list returns the registered tool', async () => {
    const app = await createMcpApp({
      name: 'test',
      version: '0.0.0',
      registerTools: (server) => {
        server.tool(
          'ping',
          'returns pong',
          async () => ({ content: [{ type: 'text', text: 'pong' }] }),
        );
      },
    });

    const res = await app.handle(
      new Request('http://localhost/mcp', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'tools/list',
          params: {},
        }),
      }),
    );

    expect(res.status).toBe(200);
    const body = (await res.json()) as { result: { tools: Array<{ name: string }> } };
    expect(body.result.tools.map((t) => t.name)).toContain('ping');
  });

  test('CORS preflight succeeds for configured origin', async () => {
    const app = await createMcpApp({
      name: 'test',
      version: '0.0.0',
      corsOrigins: ['http://localhost:5174'],
    });
    const res = await app.handle(
      new Request('http://localhost/mcp', {
        method: 'OPTIONS',
        headers: {
          origin: 'http://localhost:5174',
          'access-control-request-method': 'POST',
          'access-control-request-headers': 'content-type',
        },
      }),
    );
    expect(res.status).toBeLessThan(400);
    expect(res.headers.get('access-control-allow-origin')).toBe('http://localhost:5174');
  });
});
