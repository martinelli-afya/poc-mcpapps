import type {
  CkdEpiInputs,
  CkdEpiValidationError,
  CkdEpiSex,
  CreatinineUnit,
} from './types.js';

const UMOL_L_TO_MG_DL = 1 / 88.4;
const VALID_SEX: ReadonlyArray<CkdEpiSex> = ['M', 'F'];
const VALID_UNITS: ReadonlyArray<'mg/dL' | 'umol/L'> = ['mg/dL', 'umol/L'];
const AGE_MIN = 18;
const AGE_MAX = 110;
const CREAT_MG_DL_MIN = 0.1;
const CREAT_MG_DL_MAX = 15;

export function validateCkdEpiInputs(
  inputs: CkdEpiInputs,
): CkdEpiValidationError[] {
  const errs: CkdEpiValidationError[] = [];

  if (!VALID_UNITS.includes(inputs.creatinine_unit)) {
    errs.push({
      field: 'creatinine_unit',
      code: 'invalid_unit',
      message: `creatinine_unit deve ser um de ${VALID_UNITS.join(', ')}`,
    });
  }

  if (typeof inputs.creatinine !== 'number' || Number.isNaN(inputs.creatinine)) {
    errs.push({
      field: 'creatinine',
      code: 'not_a_number',
      message: 'creatinine deve ser um número',
    });
  } else {
    const mgDl =
      inputs.creatinine_unit === 'mg/dL'
        ? inputs.creatinine
        : inputs.creatinine * UMOL_L_TO_MG_DL;
    if (mgDl < CREAT_MG_DL_MIN || mgDl > CREAT_MG_DL_MAX) {
      errs.push({
        field: 'creatinine',
        code: 'out_of_range',
        message: `creatinina fora da faixa plausível (${CREAT_MG_DL_MIN}–${CREAT_MG_DL_MAX} mg/dL)`,
      });
    }
  }

  if (typeof inputs.age !== 'number' || Number.isNaN(inputs.age)) {
    errs.push({
      field: 'age',
      code: 'not_a_number',
      message: 'age deve ser um número',
    });
  } else if (inputs.age < AGE_MIN || inputs.age > AGE_MAX) {
    errs.push({
      field: 'age',
      code: 'out_of_range',
      message: `idade deve estar entre ${AGE_MIN} e ${AGE_MAX}`,
    });
  }

  if (!VALID_SEX.includes(inputs.sex)) {
    errs.push({
      field: 'sex',
      code: 'invalid_sex',
      message: `sex deve ser ${VALID_SEX.join(' ou ')}`,
    });
  }

  return errs;
}

export function validateCkdEpiInputsPartial(
  input: Partial<CkdEpiInputs>,
): Partial<CkdEpiInputs> {
  const out: Partial<CkdEpiInputs> = {};

  const unitOk =
    typeof input.creatinine_unit === 'string' &&
    VALID_UNITS.includes(input.creatinine_unit);

  if (unitOk) {
    out.creatinine_unit = input.creatinine_unit as CreatinineUnit;
  }

  if (
    typeof input.creatinine === 'number' &&
    Number.isFinite(input.creatinine) &&
    unitOk
  ) {
    const mgDl =
      input.creatinine_unit === 'mg/dL'
        ? input.creatinine
        : input.creatinine * UMOL_L_TO_MG_DL;
    if (mgDl >= CREAT_MG_DL_MIN && mgDl <= CREAT_MG_DL_MAX) {
      out.creatinine = input.creatinine;
    }
  }

  if (
    typeof input.age === 'number' &&
    Number.isFinite(input.age) &&
    Number.isInteger(input.age) &&
    input.age >= AGE_MIN &&
    input.age <= AGE_MAX
  ) {
    out.age = input.age;
  }

  if (
    typeof input.sex === 'string' &&
    VALID_SEX.includes(input.sex as CkdEpiSex)
  ) {
    out.sex = input.sex as CkdEpiSex;
  }

  return out;
}
