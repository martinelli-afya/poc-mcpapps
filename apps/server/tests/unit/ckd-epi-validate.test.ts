import { describe, expect, test } from 'bun:test';
import { validateCkdEpiInputs } from '../../src/domain/ckd-epi-validate.js';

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
