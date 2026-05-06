import { describe, expect, test, beforeAll, afterAll } from 'bun:test';
import { Elysia } from 'elysia';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { buildMcpServer } from '../../src/mcp/server.js';
import { mountMcpRoute } from '../../src/mcp/transport.js';

const PORT = 3569;
let listening: ReturnType<Elysia['listen']>;

async function makeClient() {
  const transport = new StreamableHTTPClientTransport(
    new URL(`http://localhost:${PORT}/mcp`),
  );
  const client = new Client({ name: 't', version: '0.0.1' });
  await client.connect(transport);
  return client;
}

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

describe('tool calculate_ckd_epi', () => {
  test('aparece em tools/list com _meta.ui.resourceUri', async () => {
    const c = await makeClient();
    const list = await c.listTools();
    const t = list.tools.find((t) => t.name === 'calculate_ckd_epi');
    expect(t).toBeDefined();
    expect((t as { _meta?: { ui?: { resourceUri?: string } } })._meta?.ui?.resourceUri).toBe(
      'ui://forms/ckd-epi/v1',
    );
    await c.close();
  });

  test('tools/call retorna structuredContent com egfr e stage', async () => {
    const c = await makeClient();
    const result = await c.callTool({
      name: 'calculate_ckd_epi',
      arguments: {
        creatinine: 1.4,
        creatinine_unit: 'mg/dL',
        age: 58,
        sex: 'M',
      },
    });
    expect(result.isError).toBeFalsy();
    const sc = (result as { structuredContent?: { egfr_rounded: number; stage: string } })
      .structuredContent;
    expect(sc?.egfr_rounded).toBe(58);
    expect(sc?.stage).toBe('G3a');
    await c.close();
  });

  test('tools/call com input inválido retorna erro estruturado', async () => {
    const c = await makeClient();
    const result = await c.callTool({
      name: 'calculate_ckd_epi',
      arguments: {
        creatinine: 1.4,
        creatinine_unit: 'mg/dL',
        age: 12, // < 18
        sex: 'M',
      },
    });
    expect(result.isError).toBe(true);
    const text = ((result as { content: { text: string }[] }).content[0]!).text;
    expect(text.toLowerCase()).toContain('idade');
    await c.close();
  });

  test('aceita μmol/L', async () => {
    const c = await makeClient();
    const result = await c.callTool({
      name: 'calculate_ckd_epi',
      arguments: {
        creatinine: 123.76,
        creatinine_unit: 'umol/L',
        age: 58,
        sex: 'M',
      },
    });
    const sc = (result as { structuredContent?: { egfr_rounded: number } }).structuredContent;
    expect(sc?.egfr_rounded).toBe(58);
    await c.close();
  });
});
