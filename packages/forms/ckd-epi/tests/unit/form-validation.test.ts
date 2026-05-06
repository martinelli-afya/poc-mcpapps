import { describe, expect, test } from 'bun:test';
import { fieldErrorsForUI } from '../../src/lib/local-validate.js';

describe('fieldErrorsForUI', () => {
  test('input válido → mapa vazio', () => {
    expect(
      fieldErrorsForUI({
        creatinine: 1.4,
        creatinine_unit: 'mg/dL',
        age: 58,
        sex: 'M',
      }),
    ).toEqual({});
  });

  test('idade fora da faixa → mensagem em pt-br', () => {
    const errs = fieldErrorsForUI({
      creatinine: 1.4,
      creatinine_unit: 'mg/dL',
      age: 12,
      sex: 'M',
    });
    expect(errs.age).toMatch(/idade/i);
  });

  test('creatinine NaN → mensagem específica', () => {
    const errs = fieldErrorsForUI({
      creatinine: Number.NaN,
      creatinine_unit: 'mg/dL',
      age: 40,
      sex: 'M',
    });
    expect(errs.creatinine).toMatch(/número/i);
  });

  test('sexo inválido → mensagem específica', () => {
    const errs = fieldErrorsForUI({
      creatinine: 1.4,
      creatinine_unit: 'mg/dL',
      age: 40,
      sex: 'X' as 'M',
    });
    expect(errs.sex).toMatch(/M ou F/i);
  });
});
