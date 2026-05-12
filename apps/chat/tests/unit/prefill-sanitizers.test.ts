import { describe, expect, test } from 'bun:test';
import { sanitizePrefill } from '../../src/chat/prefill-sanitizers.js';

describe('sanitizePrefill', () => {
  test('tool conhecida (forms__calculate_ckd_epi) — sanitiza via partial validator', () => {
    const out = sanitizePrefill('forms__calculate_ckd_epi', {
      creatinine: 1.4,
      creatinine_unit: 'mg/dL',
      age: 58,
      sex: 'F',
    });
    expect(out).toEqual({
      creatinine: 1.4,
      creatinine_unit: 'mg/dL',
      age: 58,
      sex: 'F',
    });
  });

  test('tool conhecida com 1 campo fora de faixa — descarta esse campo', () => {
    const out = sanitizePrefill('forms__calculate_ckd_epi', {
      creatinine: 50,
      creatinine_unit: 'mg/dL',
      age: 58,
      sex: 'F',
    });
    expect(out).toEqual({
      creatinine_unit: 'mg/dL',
      age: 58,
      sex: 'F',
    });
  });

  test('tool desconhecida → undefined (sem prefill)', () => {
    const out = sanitizePrefill('forms__some_unknown_tool', { x: 1 });
    expect(out).toBeUndefined();
  });

  test('tool conhecida com args vazios → {} (chamador decide se emite prefill_applied)', () => {
    const out = sanitizePrefill('forms__calculate_ckd_epi', {});
    expect(out).toEqual({});
  });
});
