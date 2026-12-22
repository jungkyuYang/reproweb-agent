import { scanForUnmaskedSecrets } from './masking.js';
import type { CausalSummary } from './trace-schema.js';

function escapeSingleQuotes(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "\\'")
    .replace(/\r/g, '\\r')
    .replace(/\n/g, '\\n');
}

export function buildPlaywrightRoutePattern(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      return `**${parsed.pathname}${parsed.search}`;
    } catch {
      return trimmed;
    }
  }
  return trimmed.startsWith('**') ? trimmed : `**${trimmed.startsWith('/') ? trimmed : `/${trimmed}`}`;
}

function sanitizeInputValue(selector: string, rawText: string): string {
  // Preserve valid HTML5 email input syntax when emails were redacted
  if (rawText === '[REDACTED_EMAIL]' || (/email/i.test(selector) && rawText.includes('[REDACTED_EMAIL]'))) {
    return 'redacted@example.invalid';
  }
  return rawText;
}

function buildLocatorExpression(selector: string): string {
  const testIdMatch = selector.match(/^\[data-testid=["']([A-Za-z0-9_-]+)["']\]$/);
  if (testIdMatch && testIdMatch[1]) {
    return `page.getByTestId('${escapeSingleQuotes(testIdMatch[1])}')`;
  }
  return `page.locator('${escapeSingleQuotes(selector)}')`;
}

export function generatePlaywrightSpec(summary: CausalSummary): string {
  const dup = summary.duplicateRequests[0];
  const failedNet = summary.causalEvents.filter(
    (ev) => ev.kind === 'network' && typeof ev.status === 'number' && ev.status >= 400
  );

  const lines: string[] = [
    "import { test, expect } from '@playwright/test';",
    '',
    `test('repro: ${escapeSingleQuotes(summary.traceId)}', async ({ page }) => {`,
    '  const consoleErrors: string[] = [];',
    "  page.on('console', (msg) => {",
    "    if (msg.type() === 'error') consoleErrors.push(msg.text());",
    '  });',
    "  page.on('pageerror', (err) => consoleErrors.push(err.message));",
  ];

  if (failedNet.length > 0) {
    lines.push(
      '  const failedResponses: string[] = [];',
      "  page.on('response', (res) => {",
      '    if (res.status() >= 400) failedResponses.push(`${res.status()} ${res.url()}`);',
      '  });'
    );
  }

  if (dup) {
    const routePattern = buildPlaywrightRoutePattern(dup.url);
    lines.push(
      '  let observedCalls = 0;',
      `  await page.route('${escapeSingleQuotes(routePattern)}', async (route) => {`,
      `    if (route.request().method() === '${escapeSingleQuotes(dup.method)}') observedCalls += 1;`,
      '    await route.continue();',
      '  });'
    );
  }

  lines.push('', `  await page.goto('${escapeSingleQuotes(summary.pageUrl)}');`);

  // Group rapid duplicate clicks on the same selector into concurrent Promise.all + response wait
  const events = summary.causalEvents;
  let i = 0;
  while (i < events.length) {
    const ev = events[i];
    if (!ev) break;
    if (ev.kind === 'input' && ev.selector) {
      const safeVal = sanitizeInputValue(ev.selector, ev.text ?? '');
      lines.push(
        `  await ${buildLocatorExpression(ev.selector)}.fill('${escapeSingleQuotes(safeVal)}');`
      );
      i += 1;
      continue;
    }
    if (ev.kind === 'click' && ev.selector) {
      const next = events[i + 1];
      if (
        dup &&
        next &&
        next.kind === 'click' &&
        next.selector === ev.selector &&
        Math.abs(next.timestampMs - ev.timestampMs) <= 500
      ) {
        const routePattern = buildPlaywrightRoutePattern(dup.url);
        const locExpr = buildLocatorExpression(ev.selector);
        lines.push(
          `  const responsePromise = page.waitForResponse((res) => res.url().includes('${escapeSingleQuotes(routePattern.replace(/^\*\*/, ''))}') && res.request().method() === '${escapeSingleQuotes(dup.method)}');`,
          '  await Promise.all([',
          `    ${locExpr}.click(),`,
          `    ${locExpr}.click(),`,
          '  ]);',
          '  await responsePromise;'
        );
        i += 2;
        continue;
      }
      lines.push(`  await ${buildLocatorExpression(ev.selector)}.click();`);
    }
    i += 1;
  }

  lines.push('');

  const sanitizeComment = (text: string): string => text.replace(/[\r\n\u2028\u2029]+/g, ' ').slice(0, 180);

  if (dup) {
    lines.push(
      `  // Guardrail: prevent duplicate ${sanitizeComment(dup.method)} requests observed (${dup.count}x) to ${sanitizeComment(dup.url)}`,
      '  expect(observedCalls).toBe(1);'
    );
  }

  if (failedNet.length > 0) {
    lines.push(
      `  // Guardrail: observed HTTP ${summary.primaryFailure?.status ?? failedNet[0]?.status} failure on ${sanitizeComment(summary.primaryFailure?.url ?? failedNet[0]?.url ?? 'endpoint')}`,
      '  expect(failedResponses).toEqual([]);'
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
  hasInvalidRouteGlob: boolean;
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

  const hasInvalidRouteGlob = /page\.route\s*\(\s*['"]\*\*https?:\/\//i.test(specCode);
  if (hasInvalidRouteGlob) {
    reasons.push('Generated spec uses an invalid "**http(s)://" route glob pattern.');
  }

  const hasNetworkRaceGuard =
    /page\.route\s*\(/.test(specCode) && /expect\s*\(\s*observedCalls\s*\)\.toBe\(1\)/.test(specCode);
  if (options?.requireNetworkRaceGuard && !hasNetworkRaceGuard) {
    reasons.push(
      'Gatekeeper: Duplicate network request was detected in trace, but spec lacks page.route() call-count assertion (expect(observedCalls).toBe(1)).'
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
    hasInvalidRouteGlob,
    unmaskedSecretCount,
    reasons,
  };
}
