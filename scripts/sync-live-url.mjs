#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const args = process.argv.slice(2);
const verifyOnly = args.includes('--verify-only');
const positionalUrl = args.find((a) => !a.startsWith('--'));

let targetUrl = positionalUrl;
if (!targetUrl && verifyOnly) {
  try {
    const links = JSON.parse(readFileSync(resolve(process.cwd(), 'public/links.json'), 'utf8'));
    if (typeof links.origin === 'string' && /^https?:\/\//.test(links.origin)) {
      targetUrl = links.origin;
    }
  } catch {
    // Fall back to canonical live URL below
  }
  targetUrl = targetUrl || 'https://reproweb-agent.vercel.app';
}

if (!targetUrl) {
  console.error('Usage: node scripts/sync-live-url.mjs <https://your-live-domain.vercel.app> [--verify-only]');
  process.exit(1);
}

const parsed = new URL(targetUrl);
const origin = parsed.origin;
const domain = parsed.host;

if (!verifyOnly) {
  const manifestPath = resolve(process.cwd(), 'public/agent-manifest.json');
  const cardPath = resolve(process.cwd(), 'public/.well-known/agent-card.json');
  const linksPath = resolve(process.cwd(), 'public/links.json');

  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  manifest.domain = domain;
  if (Array.isArray(manifest.linking?.exports) && manifest.linking.exports[0]) {
    const netName = manifest.linking.exports[0].network || 'reproweb';
    manifest.linking.exports[0].url = `${origin}/${netName}`;
  }
  if (Array.isArray(manifest.linking?.imports)) {
    for (const imp of manifest.linking.imports) {
      if (typeof imp.manifest === 'string' && imp.manifest.startsWith('./')) {
        imp.url = `${origin}/${imp.manifest.slice(2)}`;
      }
    }
  }
  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');

  const card = JSON.parse(readFileSync(cardPath, 'utf8'));
  card.url = origin;
  writeFileSync(cardPath, `${JSON.stringify(card, null, 2)}\n`, 'utf8');

  const links = JSON.parse(readFileSync(linksPath, 'utf8'));
  links.origin = origin;
  if (Array.isArray(links.exports) && links.exports[0]) {
    const netName = links.exports[0].network || 'reproweb';
    links.exports[0].url = `${origin}/${netName}`;
  }
  if (Array.isArray(links.imports)) {
    for (const imp of links.imports) {
      if (typeof imp.manifest === 'string' && imp.manifest.startsWith('./')) {
        imp.url = `${origin}/${imp.manifest.slice(2)}`;
      }
    }
  }
  writeFileSync(linksPath, `${JSON.stringify(links, null, 2)}\n`, 'utf8');

  console.log(`[SYNC] Updated domain=${domain}, origin=${origin}, peer export=${origin}/reproweb`);
}

async function checkEndpoint(path, expectedJsonKey) {
  const url = `${origin}${path}`;
  const res = await fetch(url);
  const ok = res.ok;
  let hasKey = true;
  if (expectedJsonKey && ok) {
    const data = await res.json();
    hasKey = Object.prototype.hasOwnProperty.call(data, expectedJsonKey);
  }
  const cors = res.headers.get('access-control-allow-origin');
  console.log(
    `[${ok && hasKey ? 'PASS' : 'FAIL'}] GET ${path} -> HTTP ${res.status} (key:${expectedJsonKey ?? 'html'}=${hasKey}, cors=${cors ?? 'none'})`
  );
  return ok && hasKey;
}

const checks = await Promise.all([
  checkEndpoint('/'),
  checkEndpoint('/agent-manifest.json', 'networks'),
  checkEndpoint('/links.json', 'exports'),
  checkEndpoint('/.well-known/agent-card.json', 'skills'),
  checkEndpoint('/reproweb.network.json', 'tools'),
  checkEndpoint('/agent-mcp.json', 'mcpVersion'),
]);

if (!checks.every(Boolean)) {
  console.error('[FAIL] One or more live WWAW MVP 0.3 conformance endpoints failed.');
  process.exit(1);
}

console.log(`[PASS] All 6 live WWAW MVP 0.3 endpoints verified on ${origin}`);
