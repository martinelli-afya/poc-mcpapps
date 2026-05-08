import { describe, expect, test, beforeAll, afterAll } from 'bun:test';
import { McpAggregator } from '../../src/mcp/aggregator.js';
import { createChatHandler } from '../../src/chat/orchestrator.js';
import { createAuditLogger } from '@mcp-forms/mcp-runtime';

const PORT = 13901;
let formsProc: Bun.Subprocess | null = null;

beforeAll(async () => {
  formsProc = Bun.spawn(['bun', 'src/index.ts'], {
    cwd: '../mcp-forms',
    env: { ...process.env, PORT: String(PORT) },
    stdout: 'pipe',
    stderr: 'pipe',
  });
  for (let i = 0; i < 50; i++) {
    try {
      const r = await fetch(`http://localhost:${PORT}/health`);
      if (r.ok) return;
    } catch { /* retry */ }
    await Bun.sleep(100);
  }
  throw new Error('mcp-forms subprocess did not come up');
});

afterAll(() => formsProc?.kill());

describe('chat orchestrator (integration with mcp-forms)', () => {
  test('UI tool returns ui_resource_uri and mcp_url', async () => {
    process.env.MOCK_LLM = '1';
    const aggregator = new McpAggregator([
      { namespace: 'forms', url: `http://localhost:${PORT}/mcp` },
    ]);
    await aggregator.start();
    const audit = createAuditLogger({ filePath: '/tmp/chat-test-ui.ndjson' });
    const handle = createChatHandler({ aggregator, audit });

    const r = await handle({
      messages: [{ id: 'u1', role: 'user', content: 'calcular CKD-EPI' } as never],
    });

    expect(r.assistant_message.ui_resource_uri).toBe('ui://forms/ckd-epi/v1');
    expect(r.assistant_message.mcp_url).toBe(`http://localhost:${PORT}/mcp`);
    expect(r.assistant_message.tool_name).toBe('forms__calculate_ckd_epi');
    expect(r.assistant_message.tool_use_id).toBeDefined();
  });

  test('round-trip: tool result replays back into the LLM as text', async () => {
    process.env.MOCK_LLM = '1';
    const aggregator = new McpAggregator([
      { namespace: 'forms', url: `http://localhost:${PORT}/mcp` },
    ]);
    await aggregator.start();
    const audit = createAuditLogger({ filePath: '/tmp/chat-test-rt.ndjson' });
    const handle = createChatHandler({ aggregator, audit });

    const r = await handle({
      messages: [
        { role: 'user', content: 'calcular CKD-EPI' },
        {
          role: 'assistant',
          content: 'Abrindo formulário…',
          tool_use_id: 'tu_test',
          tool_name: 'forms__calculate_ckd_epi',
        },
      ],
      tool_results: [
        {
          tool_use_id: 'tu_test',
          tool_name: 'forms__calculate_ckd_epi',
          result: {
            egfr_rounded: 78,
            stage: 'G2',
            description: 'Levemente diminuída',
          },
        },
      ],
    });

    expect(r.assistant_message.ui_resource_uri).toBeUndefined();
    expect(r.assistant_message.content).toMatch(/TFG/);
    expect(r.assistant_message.content).toContain('78');
  });
});
