import styles from '../styles/Result.module.css';

export function Disclaimer() {
  return (
    <p data-testid="disclaimer" className={styles.disclaimer}>
      Calculadora auxiliar; não substitui avaliação médica. Fórmula CKD-EPI 2021 (race-free).
    </p>
  );
}
