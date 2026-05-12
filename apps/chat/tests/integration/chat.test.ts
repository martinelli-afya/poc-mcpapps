import { describe, expect, test, beforeAll, afterAll } from 'bun:test';
import { McpAggregator } from '../../src/mcp/aggregator.js';
import { createChatHandler } from '../../src/chat/orchestrator.js';
import { createAuditLogger } from '@mcp-forms/mcp-runtime';

const PORT = 13901;
let formsProc: Bun.Subprocess | null = null;
let aggregator: McpAggregator;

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
      if (r.ok) break;
    } catch { /* retry */ }
    await Bun.sleep(100);
  }
  aggregator = new McpAggregator([
    { namespace: 'forms', url: `http://localhost:${PORT}/mcp` },
  ]);
  await aggregator.start();
  process.env.MOCK_LLM = '1';
});

afterAll(() => formsProc?.kill());

describe('chat orchestrator (integration with mcp-forms)', () => {
  test('UI tool returns ui_resource_uri and mcp_url', async () => {
    const audit = createAuditLogger({ filePath: '/tmp/chat-test-ui.ndjson' });
    const handle = createChatHandler({ aggregator, audit });

    const r = await handle({
      messages: [{ role: 'user', content: 'calcular CKD-EPI' }],
    });

    expect(r.assistant_message.ui_resource_uri).toBe('ui://forms/ckd-epi/v1');
    expect(r.assistant_message.mcp_url).toBe(`http://localhost:${PORT}/mcp`);
    expect(r.assistant_message.tool_name).toBe('forms__calculate_ckd_epi');
    expect(r.assistant_message.tool_use_id).toBeDefined();
  });

  test('round-trip: tool result replays back into the LLM as text', async () => {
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

describe('chat orchestrator prefill (integration with mcp-forms)', () => {
  test('LLM extrai args completos → prefill no assistant_message', async () => {
    const audit = createAuditLogger({ filePath: '/tmp/chat-test-prefill.ndjson' });
    const handle = createChatHandler({ aggregator, audit });

    const r = await handle({
      messages: [
        {
          role: 'user',
          content:
            'calcule CKD-EPI dessa paciente, mulher, 58 anos, creatinina 1.4 mg/dL',
        },
      ],
    });

    expect(r.assistant_message.ui_resource_uri).toBe('ui://forms/ckd-epi/v1');
    expect(r.assistant_message.prefill).toEqual({
      creatinine: 1.4,
      creatinine_unit: 'mg/dL',
      age: 58,
      sex: 'F',
    });
  });

  test('LLM extrai parcial (idade/sexo) → prefill parcial', async () => {
    const audit = createAuditLogger({ filePath: '/tmp/chat-test-prefill-partial.ndjson' });
    const handle = createChatHandler({ aggregator, audit });

    const r = await handle({
      messages: [
        {
          role: 'user',
          content: 'calcule CKD-EPI para mulher de 58 anos',
        },
      ],
    });

    expect(r.assistant_message.prefill).toEqual({ age: 58, sex: 'F' });
  });

  test('LLM extrai creatinine fora de faixa → campo descartado', async () => {
    const audit = createAuditLogger({ filePath: '/tmp/chat-test-prefill-dropped.ndjson' });
    const handle = createChatHandler({ aggregator, audit });

    const r = await handle({
      messages: [
        {
          role: 'user',
          content:
            'calcule CKD-EPI: mulher, 58 anos, creatinina 99 mg/dL',
        },
      ],
    });

    expect(r.assistant_message.prefill).toEqual({
      creatinine_unit: 'mg/dL',
      age: 58,
      sex: 'F',
    });
    expect(r.assistant_message.prefill).not.toHaveProperty('creatinine');
  });

  test('LLM não extrai nada → sem prefill (regressão)', async () => {
    const audit = createAuditLogger({ filePath: '/tmp/chat-test-prefill-none.ndjson' });
    const handle = createChatHandler({ aggregator, audit });

    const r = await handle({
      messages: [{ role: 'user', content: 'calcular CKD-EPI' }],
    });

    expect(r.assistant_message.ui_resource_uri).toBe('ui://forms/ckd-epi/v1');
    expect(r.assistant_message.prefill).toBeUndefined();
  });
});
