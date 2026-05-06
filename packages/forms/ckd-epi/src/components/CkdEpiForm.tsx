import { useState } from 'react';
import type {
  CkdEpiInputs,
  CkdEpiSex,
  CreatinineUnit,
} from '@mcp-forms/shared';
import { fieldErrorsForUI, type FormErrorMap } from '../lib/local-validate.js';
import styles from '../styles/Form.module.css';

interface Props {
  initial?: Partial<CkdEpiInputs>;
  isSubmitting: boolean;
  serverError?: string;
  onSubmit(inputs: CkdEpiInputs): void;
}

export function CkdEpiForm({ initial, isSubmitting, serverError, onSubmit }: Props) {
  const [creatinine, setCreatinine] = useState<string>(
    initial?.creatinine != null ? String(initial.creatinine) : '',
  );
  const [unit, setUnit] = useState<CreatinineUnit>(
    (initial?.creatinine_unit as CreatinineUnit) ?? 'mg/dL',
  );
  const [age, setAge] = useState<string>(
    initial?.age != null ? String(initial.age) : '',
  );
  const [sex, setSex] = useState<CkdEpiSex | ''>(
    (initial?.sex as CkdEpiSex) ?? '',
  );
  const [errors, setErrors] = useState<FormErrorMap>({});

  function build(): CkdEpiInputs {
    return {
      creatinine: Number(creatinine),
      creatinine_unit: unit,
      age: Number(age),
      sex: sex as CkdEpiSex,
    };
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const inputs = build();
    const errs = fieldErrorsForUI(inputs);
    setErrors(errs);
    if (Object.keys(errs).length === 0) onSubmit(inputs);
  }

  return (
    <form className={styles.form} onSubmit={handleSubmit} noValidate>
      <div className={styles.row}>
        <div className={styles.field}>
          <label className={styles.label} htmlFor="creatinine">
            Creatinina sérica
          </label>
          <input
            id="creatinine"
            className={styles.input}
            type="number"
            step="0.01"
            inputMode="decimal"
            value={creatinine}
            onChange={(e) => setCreatinine(e.target.value)}
          />
          {errors.creatinine && (
            <span data-testid="error-creatinine" className={styles.error}>
              {errors.creatinine}
            </span>
          )}
        </div>
        <div className={styles.field}>
          <span className={styles.label} aria-hidden="true">
            Unidade
          </span>
          <select
            id="unit"
            aria-label="Unidade"
            className={styles.select}
            value={unit}
            onChange={(e) => setUnit(e.target.value as CreatinineUnit)}
          >
            <option value="mg/dL">mg/dL</option>
            <option value="umol/L">μmol/L</option>
          </select>
        </div>
      </div>

      <div className={styles.field}>
        <label className={styles.label} htmlFor="age">
          Idade (anos)
        </label>
        <input
          id="age"
          className={styles.input}
          type="number"
          step="1"
          inputMode="numeric"
          value={age}
          onChange={(e) => setAge(e.target.value)}
        />
        {errors.age && (
          <span data-testid="error-age" className={styles.error}>
            {errors.age}
          </span>
        )}
      </div>

      <div className={styles.field}>
        <label className={styles.label} htmlFor="sex">
          Sexo biológico
        </label>
        <select
          id="sex"
          className={styles.select}
          value={sex}
          onChange={(e) => setSex(e.target.value as CkdEpiSex | '')}
        >
          <option value="">Selecione…</option>
          <option value="M">M</option>
          <option value="F">F</option>
        </select>
        {errors.sex && (
          <span data-testid="error-sex" className={styles.error}>
            {errors.sex}
          </span>
        )}
      </div>

      {serverError && (
        <div data-testid="server-error" className={styles.serverError}>
          {serverError}
        </div>
      )}

      <button className={styles.submit} type="submit" disabled={isSubmitting}>
        {isSubmitting ? 'Calculando…' : 'Calcular'}
      </button>
    </form>
  );
}
