#!/usr/bin/env node
/**
 * Automated guided browser demo runner for recording the <2-minute Devpost video.
 * Usage: node scripts/record-demo-flow.mjs [url]
 * Default URL: http://localhost:4173
 */
import { chromium } from '@playwright/test';

const targetUrl = process.argv[2] || 'http://localhost:4173';
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await chromium.launch({ headless: false, slowMo: 180 });
const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
const page = await context.newPage();

console.log(`[DEMO] Opening ${targetUrl} ... Start screen recording now!`);
await page.goto(targetUrl);
await pause(3000);

// 1. Highlight BYOK dropdown options
const providerSelect = page.getByLabel('LLM Provider');
await providerSelect.selectOption('mozilla_otari');
await pause(1800);
await providerSelect.selectOption('sandbox_fallback');
await pause(1200);

// 2. Trigger live double-click race bug -> Round 1 REJECT -> Round 2 HARDENED PASS
const payBtn = page.getByRole('button', { name: 'Pay $49 (Double-Click)' });
await payBtn.click();
await pause(350);
await payBtn.click();
await pause(3500);

// 3. Compare Round 1 Rejected Draft vs Round 2 Hardened PASS
await page.getByRole('button', { name: 'Round 1 · Rejected Draft' }).click();
await pause(2500);
await page.getByRole('button', { name: 'Round 2 · Hardened PASS' }).click();
await pause(2500);

// 4. Demonstrate pasting a real stack trace / HTTP 500 error log
const rawLogBox = page.locator('#raw-bug-log');
await rawLogBox.scrollIntoViewIfNeeded();
await rawLogBox.fill(
  'https://billing.acme.test/invoices #pay-now POST /api/charge 500 TypeError: Cannot read id Bearer sk-proj-99887766554433221100aabb'
);
await pause(1200);
await page.getByRole('button', { name: /Parse & Run Real Bug Log/ }).click();
await pause(2800);

// 5. Scroll to A2A Peer Inspector and verify 100/100 compatibility
const inspectBtn = page.getByRole('button', { name: 'Inspect A2A Card' });
await inspectBtn.scrollIntoViewIfNeeded();
await pause(1000);
await inspectBtn.click();
await pause(3000);

console.log('[DEMO] Guided walkthrough finished. Close browser when done recording.');
await browser.close();
