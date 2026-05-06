import { describe, expect, test, beforeAll, afterAll } from 'bun:test';
import { Elysia } from 'elysia';
import { registerRoutes } from '../../src/http/routes.js';

const PORT = 3570;
let listening: ReturnType<Elysia['listen']>;

// Fake mínimo do SDK OpenAI (Databricks fala OpenAI-compatible). Injetado via registerRoutes.
const fakeOpenAI = {
  chat: {
    completions: {
      create: async () => ({
        id: 'chatcmpl-1',
        object: 'chat.completion',
        created: 0,
        model: 'databricks-claude-sonnet-4',
        choices: [
          {
            index: 0,
            finish_reason: 'tool_calls',
            message: {
              role: 'assistant',
              content: 'Vou abrir o formulário de CKD-EPI.',
              tool_calls: [
                {
                  id: 'tu_1',
                  type: 'function',
                  function: {
                    name: 'calculate_ckd_epi',
                    arguments: '{}',
                  },
                },
              ],
            },
          },
        ],
        usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
      }),
    },
  },
};

beforeAll(async () => {
  process.env.DATABRICKS_TOKEN = 'dapi-test';
  process.env.DATABRICKS_BASE_URL = 'https://example.cloud.databricks.com/serving-endpoints';
  process.env.DATABRICKS_MODEL = 'databricks-claude-sonnet-4';
  process.env.AUDIT_LOG_PATH = '/tmp/mcp-forms-test-audit.ndjson';
  const app = new Elysia();
  await registerRoutes(app, { openai: fakeOpenAI as never });
  listening = app.listen(PORT);
});

afterAll(async () => {
  await listening.stop?.();
});

describe('POST /chat', () => {
  test('intent CKD-EPI → resposta com ui_resource_uri', async () => {
    const r = await fetch(`http://localhost:${PORT}/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messages: [{ role: 'user', content: 'calcular CKD-EPI' }],
      }),
    });
    expect(r.status).toBe(200);
    const body = (await r.json()) as {
      assistant_message: {
        content: string;
        ui_resource_uri?: string;
        tool_use_id?: string;
        tool_name?: string;
      };
    };
    expect(body.assistant_message.content).toMatch(/CKD-EPI/i);
    expect(body.assistant_message.ui_resource_uri).toBe('ui://forms/ckd-epi/v1');
    expect(body.assistant_message.tool_use_id).toBe('tu_1');
    expect(body.assistant_message.tool_name).toBe('calculate_ckd_epi');
  });
});
