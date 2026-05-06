import type { Page, FrameLocator } from '@playwright/test';

export interface ClinicalCase {
  label: string;
  inputs: {
    creatinine: string;
    unit: 'mg/dL' | 'umol/L';
    age: string;
    sex: 'M' | 'F';
  };
  expectedEgfrRounded: string;
  expectedStage: 'G1' | 'G2' | 'G3a' | 'G3b' | 'G4' | 'G5';
}

export const CLINICAL_CASES: ClinicalCase[] = [
  { label: 'Male 58y Scr 1.4', inputs: { creatinine: '1.4', unit: 'mg/dL', age: '58', sex: 'M' }, expectedEgfrRounded: '58', expectedStage: 'G3a' },
  { label: 'Female 45y Scr 0.9', inputs: { creatinine: '0.9', unit: 'mg/dL', age: '45', sex: 'F' }, expectedEgfrRounded: '80', expectedStage: 'G2' },
  { label: 'Male 30y Scr 0.8', inputs: { creatinine: '0.8', unit: 'mg/dL', age: '30', sex: 'M' }, expectedEgfrRounded: '122', expectedStage: 'G1' },
  { label: 'Female 75y Scr 2.5', inputs: { creatinine: '2.5', unit: 'mg/dL', age: '75', sex: 'F' }, expectedEgfrRounded: '20', expectedStage: 'G4' },
  { label: 'Male 65y Scr 5.0', inputs: { creatinine: '5.0', unit: 'mg/dL', age: '65', sex: 'M' }, expectedEgfrRounded: '12', expectedStage: 'G5' },
];

export async function fillAndSubmit(
  iframe: FrameLocator,
  c: ClinicalCase['inputs'],
): Promise<void> {
  // "Unidade" contains "idade" as substring; use exact labels to avoid ambiguity
  await iframe.getByLabel(/creatinina/i).fill(c.creatinine);
  await iframe.getByLabel('Unidade', { exact: true }).selectOption(c.unit);
  await iframe.getByLabel('Idade (anos)', { exact: true }).fill(c.age);
  await iframe.getByLabel(/sexo/i).selectOption(c.sex);
  await iframe.getByRole('button', { name: /calcular/i }).click();
}

export async function sendChat(page: Page, text: string): Promise<void> {
  await page.getByLabel('mensagem').fill(text);
  await page.getByRole('button', { name: /enviar/i }).click();
}

export function formIframe(page: Page): FrameLocator {
  // The UIResourceRenderer renders the form as srcDoc in an iframe inside [data-testid=ui-block].
  // Since proxy is same-origin, it falls back to srcDoc mode (single iframe).
  return page.frameLocator('[data-testid=ui-block] iframe').last();
}
