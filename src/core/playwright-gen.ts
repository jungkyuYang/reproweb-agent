import { scanForUnmaskedSecrets } from './masking.ts';
import type { CausalSummary } from './trace-schema.ts';

function escapeSingleQuotes(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "\\'")
    .replace(/\r/g, '\\r')
    .replace(/\n/g, '\\n');
}

export function generatePlaywrightSpec(
  summary: CausalSummary,
  options?: { hardened?: boolean }
): string {
  const hardened = options?.hardened ?? true;
  const dup = summary.duplicateRequests[0];

  const lines: string[] = [
    "import { test, expect } from '@playwright/test';",
    '',
    `test('repro: ${escapeSingleQuotes(summary.traceId)}', async ({ page }) => {`,
    '  const consoleErrors: string[] = [];',
    "  page.on('console', (msg) => {",
    "    if (msg.type() === 'error') consoleErrors.push(msg.text());",
    '  });',
  ];

  if (hardened && dup) {
    lines.push(
      '  let observedCalls = 0;',
      `  await page.route('**${escapeSingleQuotes(dup.url)}', async (route) => {`,
      `    if (route.request().method() === '${escapeSingleQuotes(dup.method)}') observedCalls += 1;`,
      '    await route.continue();',
      '  });'
    );
  }

  lines.push('', `  await page.goto('${escapeSingleQuotes(summary.pageUrl)}');`);

  for (const ev of summary.causalEvents) {
    if (ev.kind === 'click' && ev.selector) {
      lines.push(`  await page.locator('${escapeSingleQuotes(ev.selector)}').click();`);
    } else if (ev.kind === 'input' && ev.selector) {
      lines.push(
        `  await page.locator('${escapeSingleQuotes(ev.selector)}').fill('${escapeSingleQuotes(ev.text ?? '')}');`
      );
    }
  }

  lines.push('');

  if (dup) {
    lines.push(
      `  // Guardrail: prevent duplicate ${dup.method} requests observed (${dup.count}x) to ${dup.url}`
    );
    if (hardened) {
      lines.push('  expect(observedCalls).toBe(1);');
    }
  }

  if (summary.primaryFailure?.kind === 'network' && summary.primaryFailure.status) {
    lines.push(
      `  // Primary observed failure: HTTP ${summary.primaryFailure.status} on ${summary.primaryFailure.url ?? 'endpoint'}`
    );
  }

  lines.push('  expect(consoleErrors).toEqual([]);');
  lines.push('});');
  lines.push('');

  return lines.join('\n');
}

export interface GatekeeperReport {
  pass: boolean;
  hasAssertions: boolean;
  hasNetworkRaceGuard: boolean;
  unmaskedSecretCount: number;
  reasons: string[];
}

export function validateGeneratedSpec(
  specCode: string,
  options?: { requireNetworkRaceGuard?: boolean }
): GatekeeperReport {
  const reasons: string[] = [];
  const hasAssertions = /\bexpect\s*\(/.test(specCode);
  if (!hasAssertions) {
    reasons.push('Generated spec is missing deterministic expect() assertions.');
  }

  const hasNetworkRaceGuard =
    /page\.route\s*\(/.test(specCode) && /expect\s*\(\s*observedCalls\s*\)\.toBe\(1\)/.test(specCode);
  if (options?.requireNetworkRaceGuard && !hasNetworkRaceGuard) {
    reasons.push(
      'Adversarial Gate: Duplicate network request was detected in trace, but spec lacks page.route() call-count assertion (expect(observedCalls).toBe(1)).'
    );
  }

  const secretFindings = scanForUnmaskedSecrets(specCode);
  const unmaskedSecretCount = secretFindings.reduce((acc, f) => acc + f.count, 0);
  if (unmaskedSecretCount > 0) {
    reasons.push(`Detected ${unmaskedSecretCount} unmasked secret pattern(s) in generated spec.`);
  }

  return {
    pass: reasons.length === 0,
    hasAssertions,
    hasNetworkRaceGuard,
    unmaskedSecretCount,
    reasons,
  };
}
