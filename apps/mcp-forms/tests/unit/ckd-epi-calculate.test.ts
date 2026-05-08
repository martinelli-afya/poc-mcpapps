import { describe, expect, test } from 'bun:test';
import { ckdEpiCalculate } from '../../src/domain/ckd-epi-calculate.js';

// Casos calculados a partir da fórmula oficial CKD-EPI 2021. Tolerância ±0.5 mL/min/1.73m².
describe('ckdEpiCalculate (CKD-EPI 2021 race-free)', () => {
  test('Male, 58y, Scr 1.4 mg/dL → ~58 (G3a)', () => {
    const r = ckdEpiCalculate({
      creatinine: 1.4,
      creatinine_unit: 'mg/dL',
      age: 58,
      sex: 'M',
    });
    expect(r.egfr).toBeCloseTo(58.25, 1);
    expect(r.egfr_rounded).toBe(58);
    expect(r.stage).toBe('G3a');
    expect(r.formula_version).toBe('ckd-epi-2021');
  });

  test('Female, 45y, Scr 0.9 mg/dL → ~80 (G2)', () => {
    const r = ckdEpiCalculate({
      creatinine: 0.9,
      creatinine_unit: 'mg/dL',
      age: 45,
      sex: 'F',
    });
    expect(r.egfr).toBeCloseTo(80.36, 1);
    expect(r.stage).toBe('G2');
  });

  test('Male, 30y, Scr 0.8 mg/dL → ~122 (G1)', () => {
    const r = ckdEpiCalculate({
      creatinine: 0.8,
      creatinine_unit: 'mg/dL',
      age: 30,
      sex: 'M',
    });
    expect(r.egfr).toBeCloseTo(122.10, 1);
    expect(r.stage).toBe('G1');
  });

  test('Female, 75y, Scr 2.5 mg/dL → ~20 (G4)', () => {
    const r = ckdEpiCalculate({
      creatinine: 2.5,
      creatinine_unit: 'mg/dL',
      age: 75,
      sex: 'F',
    });
    expect(r.egfr).toBeCloseTo(19.58, 1);
    expect(r.stage).toBe('G4');
  });

  test('Male, 65y, Scr 5.0 mg/dL → ~12 (G5)', () => {
    const r = ckdEpiCalculate({
      creatinine: 5.0,
      creatinine_unit: 'mg/dL',
      age: 65,
      sex: 'M',
    });
    expect(r.egfr).toBeCloseTo(12.11, 1);
    expect(r.stage).toBe('G5');
  });

  test('aceita μmol/L convertendo para mg/dL', () => {
    // 1.4 mg/dL ≈ 123.76 μmol/L (factor 88.4)
    const r = ckdEpiCalculate({
      creatinine: 123.76,
      creatinine_unit: 'umol/L',
      age: 58,
      sex: 'M',
    });
    expect(r.egfr).toBeCloseTo(58.25, 1);
    expect(r.inputs_normalized.creatinine_mg_dl).toBeCloseTo(1.4, 2);
  });

  test('inclui timestamp ISO em calculated_at', () => {
    const r = ckdEpiCalculate({
      creatinine: 1.0,
      creatinine_unit: 'mg/dL',
      age: 40,
      sex: 'M',
    });
    expect(r.calculated_at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/);
  });
});
