import { expect, test } from '@playwright/test';
import { formIframe, sendChat } from './helpers.js';

test.describe('prefill', () => {
  test('prompt completo → form abre 100% preenchido e submete', async ({ page }) => {
    await page.goto('/');
    await sendChat(
      page,
      'calcule CKD-EPI dessa paciente, mulher, 58 anos, creatinina 1.4 mg/dL',
    );
    await expect(page.getByTestId('ui-block')).toBeVisible({ timeout: 10_000 });
    const iframe = formIframe(page);
    await expect(iframe.getByLabel(/creatinina/i)).toHaveValue('1.4');
    await expect(iframe.getByLabel('Unidade', { exact: true })).toHaveValue('mg/dL');
    await expect(iframe.getByLabel('Idade (anos)', { exact: true })).toHaveValue('58');
    await expect(iframe.getByLabel(/sexo/i)).toHaveValue('F');
    await iframe.getByRole('button', { name: /calcular/i }).click();
    await expect(iframe.getByTestId('egfr-value')).toBeVisible({ timeout: 10_000 });
  });

  test('prompt parcial → creatinina vazia, idade/sexo preenchidos, unidade default', async ({ page }) => {
    await page.goto('/');
    await sendChat(page, 'calcule CKD-EPI para mulher de 58 anos');
    await expect(page.getByTestId('ui-block')).toBeVisible({ timeout: 10_000 });
    const iframe = formIframe(page);
    await expect(iframe.getByLabel(/creatinina/i)).toHaveValue('');
    await expect(iframe.getByLabel('Idade (anos)', { exact: true })).toHaveValue('58');
    await expect(iframe.getByLabel(/sexo/i)).toHaveValue('F');
    // Unit defaults to mg/dL via the form's useState fallback (no prefill provided)
    await expect(iframe.getByLabel('Unidade', { exact: true })).toHaveValue('mg/dL');
  });

  test('prompt sem dados → form em branco (regressão)', async ({ page }) => {
    await page.goto('/');
    await sendChat(page, 'calcular CKD-EPI');
    await expect(page.getByTestId('ui-block')).toBeVisible({ timeout: 10_000 });
    const iframe = formIframe(page);
    await expect(iframe.getByLabel(/creatinina/i)).toHaveValue('');
    await expect(iframe.getByLabel('Idade (anos)', { exact: true })).toHaveValue('');
    await expect(iframe.getByLabel(/sexo/i)).toHaveValue('');
  });

  test('valor inválido extraído → campo descartado, demais preenchidos', async ({ page }) => {
    await page.goto('/');
    await sendChat(
      page,
      'calcule CKD-EPI: mulher, 58 anos, creatinina 99 mg/dL',
    );
    await expect(page.getByTestId('ui-block')).toBeVisible({ timeout: 10_000 });
    const iframe = formIframe(page);
    // creatinine 99 mg/dL is out of range → sanitizer drops it → field empty
    await expect(iframe.getByLabel(/creatinina/i)).toHaveValue('');
    await expect(iframe.getByLabel('Idade (anos)', { exact: true })).toHaveValue('58');
    await expect(iframe.getByLabel(/sexo/i)).toHaveValue('F');
  });
});
