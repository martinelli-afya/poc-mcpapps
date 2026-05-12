import { describe, expect, test } from 'bun:test';
import { validateCkdEpiInputs, validateCkdEpiInputsPartial } from '../src/ckd-epi-validate.js';

describe('validateCkdEpiInputs', () => {
  test('input válido retorna sem erros', () => {
    const errs = validateCkdEpiInputs({
      creatinine: 1.4,
      creatinine_unit: 'mg/dL',
      age: 58,
      sex: 'M',
    });
    expect(errs).toEqual([]);
  });

  test('idade < 18 → out_of_range', () => {
    const errs = validateCkdEpiInputs({
      creatinine: 1.0,
      creatinine_unit: 'mg/dL',
      age: 12,
      sex: 'M',
    });
    expect(errs).toEqual([
      { field: 'age', code: 'out_of_range', message: expect.any(String) },
    ]);
  });

  test('idade > 110 → out_of_range', () => {
    const errs = validateCkdEpiInputs({
      creatinine: 1.0,
      creatinine_unit: 'mg/dL',
      age: 120,
      sex: 'F',
    });
    expect(errs.some((e) => e.field === 'age' && e.code === 'out_of_range')).toBe(true);
  });

  test('creatinina < 0.1 mg/dL → out_of_range', () => {
    const errs = validateCkdEpiInputs({
      creatinine: 0.05,
      creatinine_unit: 'mg/dL',
      age: 40,
      sex: 'M',
    });
    expect(errs.some((e) => e.field === 'creatinine' && e.code === 'out_of_range')).toBe(true);
  });

  test('creatinina > 15 mg/dL → out_of_range', () => {
    const errs = validateCkdEpiInputs({
      creatinine: 20,
      creatinine_unit: 'mg/dL',
      age: 40,
      sex: 'M',
    });
    expect(errs.some((e) => e.field === 'creatinine' && e.code === 'out_of_range')).toBe(true);
  });

  test('creatinina em μmol/L convertida antes de validar', () => {
    // 5 μmol/L ≈ 0.057 mg/dL → fora da faixa
    const errs = validateCkdEpiInputs({
      creatinine: 5,
      creatinine_unit: 'umol/L',
      age: 40,
      sex: 'M',
    });
    expect(errs.some((e) => e.field === 'creatinine' && e.code === 'out_of_range')).toBe(true);
  });

  test('sexo inválido → invalid_sex', () => {
    const errs = validateCkdEpiInputs({
      creatinine: 1.0,
      creatinine_unit: 'mg/dL',
      age: 40,
      sex: 'X' as 'M',
    });
    expect(errs.some((e) => e.field === 'sex' && e.code === 'invalid_sex')).toBe(true);
  });

  test('NaN em creatinine → not_a_number', () => {
    const errs = validateCkdEpiInputs({
      creatinine: Number.NaN,
      creatinine_unit: 'mg/dL',
      age: 40,
      sex: 'M',
    });
    expect(errs.some((e) => e.field === 'creatinine' && e.code === 'not_a_number')).toBe(true);
  });
});

describe('validateCkdEpiInputsPartial', () => {
  test('todos os campos válidos → retorna o mesmo conjunto', () => {
    const out = validateCkdEpiInputsPartial({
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

  test('subset válido → mantém só o que veio', () => {
    const out = validateCkdEpiInputsPartial({ age: 58, sex: 'F' });
    expect(out).toEqual({ age: 58, sex: 'F' });
  });

  test('creatinine fora de faixa → descartada, resto preservado', () => {
    const out = validateCkdEpiInputsPartial({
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

  test('creatinine sem unidade válida → ambos descartados', () => {
    const out = validateCkdEpiInputsPartial({
      creatinine: 1.4,
      creatinine_unit: 'kg' as 'mg/dL',
    });
    expect(out).toEqual({});
  });

  test('idade < 18 → descartada', () => {
    const out = validateCkdEpiInputsPartial({ age: 5, sex: 'F' });
    expect(out).toEqual({ sex: 'F' });
  });

  test('sex inválido → descartado', () => {
    const out = validateCkdEpiInputsPartial({ age: 58, sex: 'X' as 'M' });
    expect(out).toEqual({ age: 58 });
  });

  test('input vazio → {}', () => {
    expect(validateCkdEpiInputsPartial({})).toEqual({});
  });

  test('chaves desconhecidas → ignoradas silenciosamente', () => {
    const out = validateCkdEpiInputsPartial({
      age: 58,
      weight: 70,
    } as unknown as Partial<import('../src/types.js').CkdEpiInputs>);
    expect(out).toEqual({ age: 58 });
  });

  test('creatinina em umol/L convertida antes de validar — válida', () => {
    // 100 μmol/L ≈ 1.13 mg/dL → na faixa
    const out = validateCkdEpiInputsPartial({
      creatinine: 100,
      creatinine_unit: 'umol/L',
    });
    expect(out).toEqual({ creatinine: 100, creatinine_unit: 'umol/L' });
  });

  test('NaN em creatinine → descartada', () => {
    const out = validateCkdEpiInputsPartial({
      creatinine: Number.NaN,
      creatinine_unit: 'mg/dL',
      age: 58,
    });
    expect(out).toEqual({ creatinine_unit: 'mg/dL', age: 58 });
  });
});
