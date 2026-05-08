import { describe, expect, test, beforeAll, afterAll } from 'bun:test';
import { Elysia } from 'elysia';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { registerRoutes } from '../../src/http/routes.js';

const PORT = 3571;
let listening: ReturnType<Elysia['listen']>;

beforeAll(async () => {
  process.env.DATABRICKS_TOKEN = 'dapi-test';
  process.env.DATABRICKS_BASE_URL = 'https://example.cloud.databricks.com/serving-endpoints';
  process.env.DATABRICKS_MODEL = 'databricks-claude-sonnet-4';
  process.env.AUDIT_LOG_PATH = '/tmp/mcp-forms-smoke-audit.ndjson';
  const app = new Elysia();
  await registerRoutes(app);
  listening = app.listen(PORT);
});

afterAll(async () => {
  await listening.stop?.();
});

describe('smoke e2e', () => {
  test('servidor expõe MCP funcional + audit grava entradas', async () => {
    const transport = new StreamableHTTPClientTransport(
      new URL(`http://localhost:${PORT}/mcp`),
    );
    const client = new Client({ name: 'smoke', version: '0.0.1' });
    await client.connect(transport);

    const tools = await client.listTools();
    const t = tools.tools.find((x) => x.name === 'calculate_ckd_epi');
    expect(t).toBeDefined();

    const r = await client.callTool({
      name: 'calculate_ckd_epi',
      arguments: { creatinine: 1.4, creatinine_unit: 'mg/dL', age: 58, sex: 'M' },
    });
    expect(r.isError).toBeFalsy();

    const res = await client.readResource({ uri: 'ui://forms/ckd-epi/v1' });
    expect(res.contents[0]!.mimeType).toBe('text/html');

    await client.close();
  });
});
