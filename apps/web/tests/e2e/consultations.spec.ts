import { expect, test } from '@playwright/test';
import { sendChat } from './helpers.js';

test('asking about consultations renders text answer with count', async ({ page }) => {
  await page.goto('/');
  await sendChat(page, 'me mostra as consultas');

  // The mock LLM emits a tool_call → orchestrator routes to mcp-consultations →
  // result is summarised back as text. Web should render an assistant text bubble
  // (no iframe) containing "consulta" and a number.
  const lastAssistant = page.getByTestId('msg-assistant').last();
  await expect(lastAssistant).toContainText(/consulta/i, { timeout: 15_000 });
  await expect(lastAssistant).toContainText(/\d+/);

  // No iframe should be rendered for this flow.
  await expect(page.locator('[data-testid=ui-block]')).toHaveCount(0);
});
