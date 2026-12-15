#!/usr/bin/env node
/**
 * Automated guided browser demo runner for recording the <2-minute Open Agentic Web Devpost video.
 * Usage: node scripts/record-demo-flow.mjs [url]
 * Default URL: https://reproweb-agent.vercel.app
 */
import { chromium } from '@playwright/test';

const targetUrl = process.argv[2] || 'https://reproweb-agent.vercel.app';
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await chromium.launch({ headless: false, slowMo: 160 });
const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
const page = await context.newPage();

console.log(`[DEMO] Opening ${targetUrl} ... Start screen recording now!`);
await page.goto(targetUrl, { waitUntil: 'networkidle' });
await page.getByText('Public bundle: 5/5 PASS').waitFor({ timeout: 10000 });
await pause(2600);

// 1. Highlight RFC 2119 BYOK / Mozilla Otari US & EU settings + 1-click Delete Saved Profile
const providerSelect = page.getByLabel('LLM Provider');
await providerSelect.scrollIntoViewIfNeeded();
await providerSelect.selectOption('mozilla_otari');
await pause(1800);
await page.getByRole('button', { name: 'Delete Saved Profile' }).click();
await pause(1000);

// 2. Trigger live double-click fetch race -> declarative graph + sly_data isolation + SHA-256 Verify Seal
const payBtn = page.getByRole('button', { name: 'Pay $49 (Double-Click)' });
await payBtn.scrollIntoViewIfNeeded();
await payBtn.click();
await pause(250);
await payBtn.click();
await page.getByText('APPROVED_CHECKPOINT').waitFor({ timeout: 10000 });
await pause(2400);

const verifySealBtn = page.getByRole('button', { name: 'Verify Seal' });
await verifySealBtn.click();
await pause(1800);

// 3. Demonstrate pasting a real stack trace with Google AIza key + getByTestId synthesis
await page.getByRole('tab', { name: 'Paste Bug Log' }).click();
const rawLogBox = page.locator('#raw-bug-log');
await rawLogBox.scrollIntoViewIfNeeded();
await rawLogBox.fill(
  'https://billing.acme.test/invoices [data-testid="pay-submit"] POST /api/charge 500 AIzaSyD1234567890abcdefghijklmnopqrstuvw'
);
await pause(1200);
await page.getByRole('button', { name: /Parse & Run Real Bug Log/ }).click();
await page.getByText('APPROVED_CHECKPOINT').waitFor({ timeout: 10000 });
await pause(2400);

// 4. Consent-Gated WWAW 0.3 Peer Network Composition + Prompt Injection Scan + A2A 100/100
const discoverBtn = page.getByRole('button', { name: 'Discover Peer (WWAW 0.3)' });
await discoverBtn.scrollIntoViewIfNeeded();
await discoverBtn.click();
await page.getByText('Peer Consent Gate').waitFor({ timeout: 10000 });
await pause(2200);
await page.getByRole('button', { name: 'Approve Consent & Compose Locally' }).click();
await page.getByText('WWAW 0.3 GRAPH VALID').waitFor({ timeout: 10000 });
await pause(1800);
await page.getByRole('button', { name: 'Inspect A2A Card' }).click();
await page.getByText('Score: 100/100').waitFor({ timeout: 10000 });
await pause(2400);

console.log('[DEMO] Guided walkthrough finished.');
await browser.close();
