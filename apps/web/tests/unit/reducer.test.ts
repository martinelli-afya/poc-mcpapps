import { describe, expect, test } from 'bun:test';
import { chatReducer } from '../../src/chat/reducer.js';
import { initialChatState } from '../../src/chat/types.js';
import type { CkdEpiResult } from '@mcp-forms/shared';

const SAMPLE_RESULT: CkdEpiResult = {
  egfr: 58.25,
  egfr_rounded: 58,
  stage: 'G3a',
  description: 'Levemente a moderadamente diminuída',
  formula_version: 'ckd-epi-2021',
  calculated_at: '2026-05-05T12:00:00.000Z',
  inputs_normalized: { creatinine_mg_dl: 1.4, age: 58, sex: 'M' },
};

describe('chatReducer', () => {
  test('user/submit adiciona mensagem do usuário e marca waiting=false (request/start fará isso)', () => {
    const s = chatReducer(initialChatState, {
      type: 'user/submit',
      id: 'u1',
      content: 'olá',
    });
    expect(s.messages).toEqual([{ id: 'u1', role: 'user', content: 'olá' }]);
    expect(s.isWaiting).toBe(false);
  });

  test('request/start liga isWaiting', () => {
    const s = chatReducer(initialChatState, { type: 'request/start' });
    expect(s.isWaiting).toBe(true);
    expect(s.error).toBeUndefined();
  });

  test('request/success adiciona assistant e desliga waiting', () => {
    const s = chatReducer(
      { ...initialChatState, isWaiting: true },
      {
        type: 'request/success',
        assistant: {
          id: 'a1',
          role: 'assistant',
          content: 'olá! como posso ajudar?',
        },
      },
    );
    expect(s.isWaiting).toBe(false);
    expect(s.messages).toHaveLength(1);
    expect(s.messages[0]?.role).toBe('assistant');
  });

  test('request/error desliga waiting e seta error', () => {
    const s = chatReducer(
      { ...initialChatState, isWaiting: true },
      { type: 'request/error', message: 'rede offline' },
    );
    expect(s.isWaiting).toBe(false);
    expect(s.error).toBe('rede offline');
  });

  test('tool/result anexa o resultado à mensagem com aquele tool_use_id e adiciona pendente', () => {
    const stateWithUi: typeof initialChatState = {
      ...initialChatState,
      messages: [
        {
          id: 'a1',
          role: 'assistant',
          content: '',
          ui_resource_uri: 'ui://forms/ckd-epi/v1',
          tool_use_id: 'tu_1',
          tool_name: 'calculate_ckd_epi',
        },
      ],
    };
    const s = chatReducer(stateWithUi, {
      type: 'tool/result',
      tool_use_id: 'tu_1',
      result: SAMPLE_RESULT,
    });
    expect((s.messages[0] as { tool_result: CkdEpiResult }).tool_result).toEqual(
      SAMPLE_RESULT,
    );
    expect(s.pendingToolResults['tu_1']).toEqual({
      tool_use_id: 'tu_1',
      result: SAMPLE_RESULT,
    });
  });

  test('user/submit após tool/result mantém pending até request/success limpar', () => {
    let s = chatReducer(initialChatState, {
      type: 'user/submit',
      id: 'u1',
      content: 'a',
    });
    s = chatReducer(s, {
      type: 'request/success',
      assistant: {
        id: 'a1',
        role: 'assistant',
        content: '',
        ui_resource_uri: 'ui://forms/ckd-epi/v1',
        tool_use_id: 'tu_1',
        tool_name: 'calculate_ckd_epi',
      },
    });
    s = chatReducer(s, {
      type: 'tool/result',
      tool_use_id: 'tu_1',
      result: SAMPLE_RESULT,
    });
    expect(Object.keys(s.pendingToolResults)).toEqual(['tu_1']);

    s = chatReducer(s, { type: 'user/submit', id: 'u2', content: 'b' });
    expect(Object.keys(s.pendingToolResults)).toEqual(['tu_1']);

    s = chatReducer(s, {
      type: 'request/success',
      assistant: { id: 'a2', role: 'assistant', content: 'ok' },
    });
    expect(s.pendingToolResults).toEqual({});
  });

  test('request/success preserva prefill da assistant message', () => {
    const s = chatReducer(
      { ...initialChatState, isWaiting: true },
      {
        type: 'request/success',
        assistant: {
          id: 'a1',
          role: 'assistant',
          content: 'Abrindo formulário…',
          ui_resource_uri: 'ui://forms/ckd-epi/v1',
          tool_use_id: 'tu_1',
          tool_name: 'forms__calculate_ckd_epi',
          prefill: { age: 58, sex: 'F' },
        },
      },
    );
    const msg = s.messages[0] as Extract<typeof s.messages[number], { role: 'assistant' }>;
    expect(msg.prefill).toEqual({ age: 58, sex: 'F' });
  });
});
