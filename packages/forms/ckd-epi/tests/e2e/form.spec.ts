import { expect, test, type FrameLocator } from '@playwright/test';

// "Unidade" contains "idade" as substring (un+idade), causing strict-mode conflicts with
// the age input label "Idade (anos)". Use exact match for unit select to avoid ambiguity.
function unitSelect(f: FrameLocator) {
  return f.getByLabel('Unidade', { exact: true });
}

test.describe('CKD-EPI form (mock-host)', () => {
  test('renderiza inputs vazios e botão Calcular', async ({ page }) => {
    await page.goto('/mock-host/index.html');
    const iframe = page.frameLocator('#form');
    await expect(iframe.getByRole('heading', { name: /CKD-EPI/i })).toBeVisible();
    await expect(iframe.getByLabel(/creatinina/i)).toBeVisible();
    await expect(iframe.getByLabel('Idade (anos)')).toBeVisible();
    await expect(iframe.getByLabel(/sexo/i)).toBeVisible();
    await expect(iframe.getByRole('button', { name: /calcular/i })).toBeVisible();
  });

  test('cálculo válido (Male, 58y, Scr 1.4) → mostra TFG e estágio G3a', async ({ page }) => {
    await page.goto('/mock-host/index.html');
    const f = page.frameLocator('#form');
    await f.getByLabel(/creatinina/i).fill('1.4');
    await unitSelect(f).selectOption('mg/dL');
    await f.getByLabel('Idade (anos)').fill('58');
    await f.getByLabel(/sexo/i).selectOption('M');
    await f.getByRole('button', { name: /calcular/i }).click();
    await expect(f.getByTestId('egfr-value')).toHaveText('58');
    await expect(f.getByTestId('kdigo-stage')).toHaveText(/G3a/);
  });

  test('inputs inválidos → exibe mensagens inline antes de submeter', async ({ page }) => {
    await page.goto('/mock-host/index.html');
    const f = page.frameLocator('#form');
    await f.getByLabel('Idade (anos)').fill('12');
    await f.getByLabel(/creatinina/i).fill('1.0');
    await unitSelect(f).selectOption('mg/dL');
    await f.getByLabel(/sexo/i).selectOption('M');
    await f.getByRole('button', { name: /calcular/i }).click();
    await expect(f.getByTestId('error-age')).toContainText(/idade/i);
    await expect(f.getByTestId('egfr-value')).toHaveCount(0);
  });

  test('erro do servidor (Scr fora da faixa) → mostra mensagem do servidor', async ({ page }) => {
    await page.goto('/mock-host/index.html');
    const f = page.frameLocator('#form');
    await f.getByLabel(/creatinina/i).fill('20');
    await unitSelect(f).selectOption('mg/dL');
    await f.getByLabel('Idade (anos)').fill('40');
    await f.getByLabel(/sexo/i).selectOption('M');
    await f.getByRole('button', { name: /calcular/i }).click();
    await expect(f.getByTestId('server-error')).toContainText(/creatinina/i);
  });

  test('exibe disclaimer clínico fixo', async ({ page }) => {
    await page.goto('/mock-host/index.html');
    const f = page.frameLocator('#form');
    await expect(f.getByTestId('disclaimer')).toBeVisible();
    await expect(f.getByTestId('disclaimer')).toContainText(/auxiliar/i);
  });

  test('conversão de unidade μmol/L', async ({ page }) => {
    await page.goto('/mock-host/index.html');
    const f = page.frameLocator('#form');
    await f.getByLabel(/creatinina/i).fill('123.76');
    await unitSelect(f).selectOption('umol/L');
    await f.getByLabel('Idade (anos)').fill('58');
    await f.getByLabel(/sexo/i).selectOption('M');
    await f.getByRole('button', { name: /calcular/i }).click();
    await expect(f.getByTestId('egfr-value')).toHaveText('58');
  });
});
