import type {
  CkdEpiInputs,
  CkdEpiResult,
  CkdEpiSex,
  CkdEpiStage,
} from '@mcp-forms/shared';

const UMOL_L_TO_MG_DL = 1 / 88.4;

function toMgDl(value: number, unit: 'mg/dL' | 'umol/L'): number {
  return unit === 'mg/dL' ? value : value * UMOL_L_TO_MG_DL;
}

function stageFor(egfr: number): CkdEpiStage {
  if (egfr >= 90) return 'G1';
  if (egfr >= 60) return 'G2';
  if (egfr >= 45) return 'G3a';
  if (egfr >= 30) return 'G3b';
  if (egfr >= 15) return 'G4';
  return 'G5';
}

const STAGE_DESCRIPTIONS: Record<CkdEpiStage, string> = {
  G1: 'Normal ou alta',
  G2: 'Levemente diminuída',
  G3a: 'Levemente a moderadamente diminuída',
  G3b: 'Moderadamente a severamente diminuída',
  G4: 'Severamente diminuída',
  G5: 'Falência renal',
};

interface FormulaCoefficients {
  kappa: number;
  alpha: number;
  sexMultiplier: number;
}

function coefficients(sex: CkdEpiSex): FormulaCoefficients {
  return sex === 'F'
    ? { kappa: 0.7, alpha: -0.241, sexMultiplier: 1.012 }
    : { kappa: 0.9, alpha: -0.302, sexMultiplier: 1.0 };
}

export function ckdEpiCalculate(inputs: CkdEpiInputs): CkdEpiResult {
  const scr = toMgDl(inputs.creatinine, inputs.creatinine_unit);
  const { kappa, alpha, sexMultiplier } = coefficients(inputs.sex);
  const ratio = scr / kappa;
  const minTerm = Math.pow(Math.min(ratio, 1), alpha);
  const maxTerm = Math.pow(Math.max(ratio, 1), -1.2);
  const ageTerm = Math.pow(0.9938, inputs.age);
  const egfr = 142 * minTerm * maxTerm * ageTerm * sexMultiplier;
  const egfrRounded = Math.round(egfr);
  const stage = stageFor(egfr);

  return {
    egfr,
    egfr_rounded: egfrRounded,
    stage,
    description: STAGE_DESCRIPTIONS[stage],
    formula_version: 'ckd-epi-2021',
    calculated_at: new Date().toISOString(),
    inputs_normalized: {
      creatinine_mg_dl: scr,
      age: inputs.age,
      sex: inputs.sex,
    },
  };
}
