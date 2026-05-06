import {
  validateCkdEpiInputs,
  type CkdEpiInputs,
  type CkdEpiValidationError,
} from '@mcp-forms/shared';

export type FormErrorMap = Partial<
  Record<keyof CkdEpiInputs, string>
>;

export function fieldErrorsForUI(inputs: CkdEpiInputs): FormErrorMap {
  const errors = validateCkdEpiInputs(inputs);
  const map: FormErrorMap = {};
  for (const e of errors) {
    // creatinine out_of_range is delegated to server validation;
    // only type errors (not_a_number, invalid_unit) are shown inline.
    if (e.field === 'creatinine' && e.code === 'out_of_range') continue;
    if (!map[e.field]) map[e.field] = humanize(e);
  }
  return map;
}

function humanize(err: CkdEpiValidationError): string {
  switch (err.code) {
    case 'required':
      return 'Campo obrigatório.';
    case 'not_a_number':
      return `${labelOf(err.field)} deve ser um número.`;
    case 'out_of_range':
      return err.message;
    case 'invalid_sex':
      return 'Selecione M ou F.';
    case 'invalid_unit':
      return 'Unidade inválida.';
    default:
      return err.message;
  }
}

function labelOf(field: keyof CkdEpiInputs): string {
  switch (field) {
    case 'creatinine':
      return 'Creatinina';
    case 'creatinine_unit':
      return 'Unidade';
    case 'age':
      return 'Idade';
    case 'sex':
      return 'Sexo';
  }
}
