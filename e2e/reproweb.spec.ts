import { expect, test } from '@playwright/test';

test('live conformance, 4-agent diagnostic run, and A2A peer inspection pass with zero console errors', async ({
  page,
}) => {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => {
    pageErrors.push(err.message);
  });

  await page.goto('/');

  // 1. Live Stage 1 Conformance 4/4 PASS badge
  await expect(page.getByText('Stage 1 Conformance: 4/4 PASS')).toBeVisible();

  // 2. Trigger live double-click race bug and verify adversarial Round 1 REJECT -> Round 2 PASS
  const livePayBtn = page.getByRole('button', { name: 'Pay $49 (Double-Click)' });
  await livePayBtn.click();
  await livePayBtn.click();

  await expect(page.getByText('APPROVED_CHECKPOINT')).toBeVisible();
  await expect(page.getByText('REJECT_ROUND_1')).toBeVisible();
  await expect(page.getByText('HARDEN_SPEC_R2')).toBeVisible();
  await expect(page.getByText('Unmasked Leaks: 0')).toBeVisible();
  await expect(page.locator('pre.code-output')).toContainText('expect(observedCalls).toBe(1);');

  // Toggle Round 1 Rejected Draft tab to confirm diff visibility
  await page.getByRole('button', { name: 'Round 1 · Rejected Draft' }).click();
  await expect(page.locator('pre.code-output')).not.toContainText('expect(observedCalls).toBe(1);');

  // 3. Run A2A Peer Inspector against self origin
  await page.getByRole('button', { name: 'Inspect A2A Card' }).click();
  await expect(page.getByText('Score: 100/100 · A2A COMPATIBLE')).toBeVisible();

  expect(consoleErrors).toEqual([]);
  expect(pageErrors).toEqual([]);
});
