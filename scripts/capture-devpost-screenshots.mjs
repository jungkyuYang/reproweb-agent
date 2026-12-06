#!/usr/bin/env node
import { mkdirSync } from "node:fs";
import { chromium } from "@playwright/test";

const targetUrl = process.argv[2] || "https://reproweb-agent.vercel.app";
mkdirSync("docs/screenshots", { recursive: true });

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
const pageErrors = [];
page.on("pageerror", (err) => pageErrors.push(err.message));

await page.goto(targetUrl, { waitUntil: "networkidle" });
await page.screenshot({ path: "docs/screenshots/01-hero-byok.png" });

const payBtn = page.getByRole("button", { name: /Pay \$49 \(Double-Click\)/ });
await payBtn.click();
await page.waitForTimeout(250);
await payBtn.click();
await page.waitForTimeout(2500);

await page.getByRole("button", { name: /Round 1/ }).click();
await page.waitForTimeout(500);
await page.screenshot({ path: "docs/screenshots/02-round1-reject.png" });

await page.getByRole("button", { name: /Round 2/ }).click();
await page.waitForTimeout(500);
await page.screenshot({ path: "docs/screenshots/03-round2-hardened-pass.png" });

const inspectBtn = page.getByRole("button", { name: /Inspect A2A Card/ });
await inspectBtn.scrollIntoViewIfNeeded();
await inspectBtn.click();
await page.waitForTimeout(1500);
await page.screenshot({ path: "docs/screenshots/04-a2a-inspector-100.png" });

await browser.close();
console.log(`PLAYWRIGHT_LIVE_OK URL=${targetUrl} ERRORS=${pageErrors.length}`);
if (pageErrors.length) {
  console.error(pageErrors.join("\n"));
  process.exit(1);
}
