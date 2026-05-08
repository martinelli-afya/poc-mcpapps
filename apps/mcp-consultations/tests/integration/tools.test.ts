import { describe, expect, test, beforeAll, afterAll } from 'bun:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const PORT = 13902;
let proc: Bun.Subprocess | null = null;
let client: Client;

beforeAll(async () => {
  proc = Bun.spawn(['bun', 'src/index.ts'], {
    cwd: '.',
    env: { ...process.env, PORT: String(PORT) },
    stdout: 'pipe',
    stderr: 'pipe',
  });
  for (let i = 0; i < 50; i++) {
    try {
      const r = await fetch(`http://localhost:${PORT}/health`);
      if (r.ok) break;
    } catch { /* retry */ }
    await Bun.sleep(100);
  }
  client = new Client({ name: 'test', version: '0.0.0' });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(`http://localhost:${PORT}/mcp`)),
  );
});

afterAll(() => proc?.kill());

describe('mcp-consultations integration', () => {
  test('lists tools', async () => {
    const list = await client.listTools();
    const names = list.tools.map((t) => t.name).sort();
    expect(names).toEqual(['get_consultation_details', 'list_patient_consultations']);
  });

  test('list_patient_consultations returns summaries for an existing patient', async () => {
    const r = (await client.callTool({
      name: 'list_patient_consultations',
      arguments: { patient_id: 'p-100' },
    })) as unknown as { structuredContent: { items: Array<{ id: string }> } };
    const ids = r.structuredContent.items.map((i) => i.id);
    expect(ids.length).toBeGreaterThanOrEqual(2);
  });

  test('get_consultation_details returns a known record', async () => {
    const r = (await client.callTool({
      name: 'get_consultation_details',
      arguments: { consultation_id: 'c-002' },
    })) as unknown as { structuredContent: { id: string; anamnesis: string } };
    expect(r.structuredContent.id).toBe('c-002');
    expect(r.structuredContent.anamnesis.length).toBeGreaterThan(0);
  });

  test('get_consultation_details returns isError for unknown id', async () => {
    const r = (await client.callTool({
      name: 'get_consultation_details',
      arguments: { consultation_id: 'nope' },
    })) as unknown as { isError?: boolean };
    expect(r.isError).toBe(true);
  });
});
