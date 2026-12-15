import { expect, test } from '@playwright/test';

test('publication badge and link follow the manifest when a network moves or its entry disappears', async ({ page }) => {
  let missingEntry = false;
  await page.route('**/agent-manifest.json', async (route) => {
    const response = await route.fetch();
    const manifest = await response.json();
    manifest.networks[0].hocon = './relocated.network.json';
    if (missingEntry) manifest.networks[0].front_man = 'not_in_this_network';
    await route.fulfill({ json: manifest });
  });
  await page.route('**/relocated.network.json', async (route) => {
    const response = await route.fetch({ url: new URL('/reproweb.network.json', route.request().url()).href });
    await route.fulfill({ response });
  });
  await page.goto('/');
  await expect(page.getByText('Public bundle: 5/5 PASS')).toBeVisible();
  await expect(page.getByRole('link', { name: 'network.json', exact: true })).toHaveAttribute(
    'href',
    /\/relocated\.network\.json$/
  );
  missingEntry = true;
  await page.reload();
  await expect(page.getByText('Public bundle: CHECK')).toBeVisible();
});

test('WWAW 0.3 live conformance, declarative network run with sly_data & SHA-256 seal, BYOK setup guard, and consent-gated Peer Composition', async ({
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

  // 1. Live WWAW 0.3 public bundle checks (5/5) + Panel 1 input mode tabs
  await expect(page.getByText('Public bundle: 5/5 PASS')).toBeVisible();
  await page.getByRole('tab', { name: 'Paste Bug Log' }).click();
  await expect(page.getByRole('button', { name: 'Parse & Run Real Bug Log' })).toBeVisible();
  await page.getByRole('tab', { name: 'Fixtures & JSON' }).click();
  await expect(page.locator('#trace-json')).toBeVisible();
  await page.getByRole('tab', { name: 'Live Race Trigger' }).click();

  // 2. Trigger live double-click fetch race and verify declarative graph + sly_data + SHA-256 seal
  const livePayBtn = page.getByRole('button', { name: 'Pay $49 (Double-Click)' });
  await livePayBtn.click();
  await livePayBtn.click();

  await expect(page.getByText('APPROVED_CHECKPOINT')).toBeVisible();
  await expect(page.getByText('Live WWAW 0.3 Network Topology')).toBeVisible();
  await expect(page.getByText('LOAD_GRAPH_AND_INGEST')).toBeVisible();
  await expect(page.getByText('Unmasked Leaks: 0')).toBeVisible();
  await expect(page.getByText(/SHA-256 Audit Seal: [a-f0-9]{64}/)).toBeVisible();
  await expect(page.locator('pre.code-output')).toContainText('expect(observedCalls).toBe(1);');

  // 2b. Verify interactive 1-line cryptographic tamper proof & authentic restoration
  await page.getByRole('button', { name: 'Simulate 1-Line Tamper' }).click();
  await expect(page.getByRole('alert')).toContainText('SHA-256 Audit Seal Mismatch');
  await page.getByRole('button', { name: 'Restore Authentic Spec' }).click();
  await expect(page.getByRole('button', { name: 'Seal Verified ✓' })).toBeVisible();

  // 3. Verify BYOK RFC 2119 MUST: missing key halts with setup error + profile delete works
  await page.getByRole('radio', { name: 'Mozilla Otari' }).click();
  await page.getByRole('button', { name: 'Run Declarative Diagnostic Network' }).click();
  await expect(page.getByRole('alert')).toContainText('API key required');
  await page.getByRole('button', { name: 'Delete Saved Profile' }).click();
  await expect(page.getByRole('radio', { name: 'Sandbox (Free)' })).toHaveAttribute('aria-checked', 'true');

  // 4. Verify WWAW 0.3 Consent-Gated Federated Specialist Peer Composition + Hostile Peer Defense + A2A Card
  await page.getByRole('button', { name: 'Discover Peer (WWAW 0.3)' }).click();
  await expect(page.getByText('Peer Consent Gate')).toBeVisible();
  await expect(page.getByText('Prompt Injection Scan: CLEAN')).toBeVisible();
  await page.getByRole('button', { name: 'Approve Consent & Compose Locally' }).click();
  await expect(page.getByText('Composed Locally: remediation_advisor')).toBeVisible();
  await expect(page.getByText('WWAW 0.3 GRAPH VALID')).toBeVisible();
  await expect(page.getByText('BYOK Sent to Peer: NO')).toBeVisible();
  await expect(page.getByText('sly_data Sent to Peer: NO')).toBeVisible();

  await page.getByRole('button', { name: 'Execute Federated Peer on Masked Summary' }).click();
  await expect(page.getByText('Federated Execution Complete: remediation_advisor')).toBeVisible();
  await expect(page.getByText('raw_trace: STRIPPED · 0 Leaks')).toBeVisible();
  await expect(page.getByText('Client Remediation Patch')).toBeVisible();

  await page.getByRole('button', { name: 'Simulate Hostile Peer (Prompt Injection Defense)' }).click();
  await expect(page.getByText(/INJECTION RISK \(\d+\)/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Blocked: High-Severity Prompt Injection' })).toBeDisabled();
  await page.getByRole('button', { name: 'Deny' }).click();

  await page.getByRole('button', { name: 'Preset: ReproWeb Self Node' }).click();
  await expect(page.getByText('Peer Consent Gate — ReproWeb Agent')).toBeVisible();
  await page.getByRole('button', { name: 'Inspect A2A Card' }).click();
  await expect(page.getByText('Score: 100/100 · A2A COMPATIBLE')).toBeVisible();

  expect(consoleErrors).toEqual([]);
  expect(pageErrors).toEqual([]);
});

test('responsive layout and toast geometry invariants hold across desktop and 390px mobile', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '1-Click Full WWAW 0.3 Demo' }).click();
  await expect(page.locator('.shield-mastery-pill')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.toast-banner')).toBeVisible();

  const metrics = await page.evaluate(() => {
    const overflowPx = Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth));
    const tabViolations: string[] = [];
    for (const tab of document.querySelectorAll<HTMLElement>('[role="tab"]')) {
      const r = tab.getBoundingClientRect();
      const pr = tab.parentElement?.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      if (tab.scrollWidth > tab.clientWidth + 1) {
        tabViolations.push(`text-clipped:${tab.textContent?.trim()}`);
      }
      if (pr && r.right > pr.right + 1) {
        tabViolations.push(`parent-overflow:${tab.textContent?.trim()}`);
      }
    }
    const toast = document.querySelector<HTMLElement>('.toast-banner');
    const tr = toast?.getBoundingClientRect();
    const toastRadius = toast ? parseFloat(getComputedStyle(toast).borderRadius) : 0;
    return {
      overflowPx,
      tabViolations,
      toastRadius,
      toastInBounds: tr ? tr.left >= 4 && tr.right <= window.innerWidth - 4 : false,
    };
  });

  expect(metrics.overflowPx).toBe(0);
  expect(metrics.tabViolations).toEqual([]);
  expect(metrics.toastRadius).toBeLessThanOrEqual(20);
  expect(metrics.toastInBounds).toBe(true);
});
