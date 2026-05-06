import { expect, test } from '@playwright/test';
import { CLINICAL_CASES, fillAndSubmit, formIframe, sendChat } from './helpers.js';

test.describe('roundtrip end-to-end CKD-EPI', () => {
  for (const c of CLINICAL_CASES) {
    test(`caso ${c.label} → eGFR ${c.expectedEgfrRounded} ${c.expectedStage}`, async ({ page }) => {
      await page.goto('/');
      await sendChat(page, 'calcular CKD-EPI');

      await expect(page.getByTestId('ui-block')).toBeVisible({ timeout: 10_000 });

      const iframe = formIframe(page);
      await fillAndSubmit(iframe, c.inputs);

      await expect(iframe.getByTestId('egfr-value')).toHaveText(c.expectedEgfrRounded);
      await expect(iframe.getByTestId('kdigo-stage')).toHaveText(new RegExp(c.expectedStage));

      // Next message should reflect awareness of the result
      await sendChat(page, 'o que esse resultado significa?');
      const lastAssistant = page.getByTestId('msg-assistant').last();
      await expect(lastAssistant).toContainText(new RegExp(c.expectedStage), {
        timeout: 10_000,
      });
    });
  }

  test('input fora da faixa → server error visível no form', async ({ page }) => {
    await page.goto('/');
    await sendChat(page, 'calcular CKD-EPI');
    await expect(page.getByTestId('ui-block')).toBeVisible({ timeout: 10_000 });
    const iframe = formIframe(page);
    await fillAndSubmit(iframe, {
      creatinine: '20',
      unit: 'mg/dL',
      age: '40',
      sex: 'M',
    });
    await expect(iframe.getByTestId('server-error')).toContainText(/creatinina/i);
  });
});
