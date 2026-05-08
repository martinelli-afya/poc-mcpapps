import { describe, expect, test, beforeAll, afterAll } from 'bun:test';
import { McpAggregator } from '../../src/mcp/aggregator.js';
import { createChatHandler } from '../../src/chat/orchestrator.js';
import { createAuditLogger } from '@mcp-forms/mcp-runtime';

const PORT = 13903;
let consultsProc: Bun.Subprocess | null = null;
let aggregator: McpAggregator;

beforeAll(async () => {
  consultsProc = Bun.spawn(['bun', 'src/index.ts'], {
    cwd: '../mcp-consultations',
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
  aggregator = new McpAggregator([
    { namespace: 'consultations', url: `http://localhost:${PORT}/mcp` },
  ]);
  await aggregator.start();
  process.env.MOCK_LLM = '1';
});

afterAll(() => consultsProc?.kill());

describe('chat → consultations no-UI flow', () => {
  test('asks about consultations → text response with count', async () => {
    const audit = createAuditLogger({
      filePath: '/tmp/chat-consults-test.ndjson',
    });
    const handle = createChatHandler({ aggregator, audit });

    const r = await handle({
      messages: [
        { role: 'user', content: 'me mostra as consultas do paciente' },
      ],
    });

    expect(r.assistant_message.ui_resource_uri).toBeUndefined();
    expect(r.assistant_message.content).toMatch(/consulta/i);
    expect(r.assistant_message.content).toMatch(/\d+/);
  });
});
