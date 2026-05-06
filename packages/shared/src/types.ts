export type CkdEpiSex = 'M' | 'F';

export type CkdEpiStage = 'G1' | 'G2' | 'G3a' | 'G3b' | 'G4' | 'G5';

export type CreatinineUnit = 'mg/dL' | 'umol/L';

export interface CkdEpiInputs {
  creatinine: number;
  creatinine_unit: CreatinineUnit;
  age: number;
  sex: CkdEpiSex;
}

export interface CkdEpiResult {
  egfr: number;
  egfr_rounded: number;
  stage: CkdEpiStage;
  description: string;
  formula_version: 'ckd-epi-2021';
  calculated_at: string;
  inputs_normalized: {
    creatinine_mg_dl: number;
    age: number;
    sex: CkdEpiSex;
  };
}

export interface CkdEpiValidationError {
  field: keyof CkdEpiInputs;
  message: string;
  code:
    | 'required'
    | 'out_of_range'
    | 'invalid_unit'
    | 'invalid_sex'
    | 'not_a_number';
}
