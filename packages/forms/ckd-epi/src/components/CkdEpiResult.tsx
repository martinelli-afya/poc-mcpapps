import type { CkdEpiResult as CkdEpiResultData } from '@mcp-forms/shared';
import styles from '../styles/Result.module.css';

interface Props {
  data: CkdEpiResultData;
  onAgain(): void;
}

export function CkdEpiResult({ data, onAgain }: Props) {
  return (
    <section className={styles.result}>
      <h2 className={styles.headline}>TFG estimada</h2>
      <div>
        <span data-testid="egfr-value" className={styles.egfr}>
          {data.egfr_rounded}
        </span>
        <span className={styles.unit}> mL/min/1.73m²</span>
      </div>
      <div>
        <span data-testid="kdigo-stage" className={styles.stage}>
          {data.stage}
        </span>{' '}
        <span data-testid="kdigo-description" className={styles.description}>
          — {data.description}
        </span>
      </div>
      <button type="button" className={styles.again} onClick={onAgain}>
        Calcular novamente
      </button>
    </section>
  );
}
