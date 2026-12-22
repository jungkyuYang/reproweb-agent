import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { extractCausalChain } from '../src/entities/repro-trace/causal-chain.ts';
import { maskSecrets, scanForUnmaskedSecrets } from '../src/entities/repro-trace/masking.ts';
import { generatePlaywrightSpec, validateGeneratedSpec } from '../src/entities/repro-trace/playwright-gen.ts';
import { inspectPublishedBundle } from '../src/entities/repro-trace/spec-validator.ts';
import type { ReproTrace } from '../src/entities/repro-trace/trace-schema.ts';

function readJson(relPath: string): Record<string, unknown> {
  const full = resolve(process.cwd(), relPath);
  return JSON.parse(readFileSync(full, 'utf8')) as Record<string, unknown>;
}

describe('ReproWeb Agent Core Building Blocks', () => {
  it('masks JWT, API keys, sensitive headers, emails, and card numbers with zero leaks', () => {
    const rawTrace: ReproTrace = {
      traceId: 'trace-secret-001',
      pageUrl: 'https://shop.example.com/checkout',
      capturedAt: '2026-12-04T08:00:00Z',
      events: [
        {
          id: 'e1',
          timestampMs: 1000,
          kind: 'input',
          selector: '#email',
          text: 'buyer@example.com',
        },
        {
          id: 'e2',
          timestampMs: 1200,
          kind: 'network',
          method: 'POST',
          url: '/api/checkout',
          status: 500,
          headers: {
            Authorization: 'Bearer sk-proj-1234567890abcdef123456',
          },
          payload:
            'jwt=eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U card=4111-1111-1111-1111',
        },
      ],
    };

    const { masked, totalRedactions } = maskSecrets(rawTrace);
    const serialized = JSON.stringify(masked);

    expect(totalRedactions).toBeGreaterThanOrEqual(4);
    expect(serialized).not.toContain('buyer@example.com');
    expect(serialized).not.toContain('sk-proj-1234567890abcdef123456');
    expect(serialized).not.toContain('4111-1111-1111-1111');
    expect(scanForUnmaskedSecrets(serialized)).toEqual([]);
  });

  it('extracts a 2.5-second causal window and detects duplicate POST requests', () => {
    const trace: ReproTrace = {
      traceId: 'trace-race-002',
      pageUrl: 'https://shop.example.com/checkout',
      capturedAt: '2026-12-04T08:05:00Z',
      events: [
        { id: 'old', timestampMs: 100, kind: 'click', selector: '#banner-close' },
        { id: 'c1', timestampMs: 5000, kind: 'click', selector: '#pay-btn' },
        { id: 'c2', timestampMs: 5080, kind: 'click', selector: '#pay-btn' },
        { id: 'n1', timestampMs: 5100, kind: 'network', method: 'POST', url: '/api/pay', status: 200 },
        { id: 'n2', timestampMs: 5150, kind: 'network', method: 'POST', url: '/api/pay', status: 409 },
      ],
    };

    const summary = extractCausalChain(trace, 2500);
    expect(summary.primaryFailure?.id).toBe('n2');
    expect(summary.causalEvents.map((e) => e.id)).toEqual(['c1', 'c2', 'n1', 'n2']);
    expect(summary.duplicateRequests).toEqual([{ method: 'POST', url: '/api/pay', count: 2 }]);
  });

  it('synthesizes a Playwright spec that passes deterministic gatekeeper validation', () => {
    const trace: ReproTrace = {
      traceId: 'trace-e2e-003',
      pageUrl: 'https://shop.example.com/checkout',
      capturedAt: '2026-12-04T08:10:00Z',
      events: [
        { id: 'e1', timestampMs: 2000, kind: 'click', selector: '#submit-order' },
        { id: 'e2', timestampMs: 2200, kind: 'console_error', message: 'TypeError: Cannot read properties of null' },
      ],
    };

    const { masked } = maskSecrets(trace);
    const summary = extractCausalChain(masked);
    const spec = generatePlaywrightSpec(summary);
    const gate = validateGeneratedSpec(spec);

    expect(gate.pass).toBe(true);
    expect(gate.hasAssertions).toBe(true);
    expect(gate.unmaskedSecretCount).toBe(0);
    expect(spec).toContain("await page.locator('#submit-order').click();");
  });

  it('rejects a generated spec if it leaks an API key or lacks assertions', () => {
    const leaky = "test('bad', async () => { const k = 'sk-proj-1234567890abcdef123456'; });";
    const gate = validateGeneratedSpec(leaky);
    expect(gate.pass).toBe(false);
    expect(gate.hasAssertions).toBe(false);
    expect(gate.unmaskedSecretCount).toBeGreaterThan(0);
  });

  it('emits syntactically valid TypeScript/JS Playwright specs (not just regex matches)', async () => {
    const { stripTypeScriptTypes } = await import('node:module');
    const trace: ReproTrace = {
      traceId: 'trace-syntax-check',
      pageUrl: 'https://shop.example.com/checkout',
      capturedAt: '2026-12-04T08:10:00Z',
      events: [
        { id: 'c1', timestampMs: 1000, kind: 'click', selector: '[data-testid="pay-btn"]' },
        { id: 'n1', timestampMs: 1050, kind: 'network', method: 'POST', url: '/api/pay', status: 200 },
        { id: 'n2', timestampMs: 1120, kind: 'network', method: 'POST', url: '/api/pay', status: 409 },
      ],
    };
    const { masked } = maskSecrets(trace);
    const spec = generatePlaywrightSpec(extractCausalChain(masked));
    const jsOnly = stripTypeScriptTypes(spec).replace(/^\s*import\s+[^\n]+$/gm, '');
    expect(() => new Function(jsOnly)).not.toThrow();
  });

  it('follows the published network path and checks its entry across a coordinated rename', async () => {
    const manifest = readJson('public/agent-manifest.json');
    const primary = (manifest.networks as Array<{ hocon: string; front_man: string }>)[0];
    if (!primary) throw new Error('Fixture must publish a primary network');
    const network = readJson('public/reproweb.network.json');
    const entry = (network.tools as Array<{ name: string }>).find(tool => tool.name === primary.front_man)!;
    const documents = new Map([
      ['/agent-manifest.json', manifest], ['/moved/network.json', network],
      ['/.well-known/agent-card.json', readJson('public/.well-known/agent-card.json')],
      ['/agent-mcp.json', readJson('public/agent-mcp.json')],
    ]);
    const run = () => inspectPublishedBundle(new URL('https://example.org/agent-manifest.json'), async input => {
      const doc = documents.get(new URL(String(input)).pathname);
      return doc ? Response.json(doc) : new Response(null, { status: 404 });
    });
    primary.hocon = './moved/network.json';
    expect((await run()).pass).toBe(true);
    primary.front_man = 'renamed_entry';
    expect((await run()).pass).toBe(false);
    entry.name = primary.front_man;
    expect((await run()).pass).toBe(true);
    primary.hocon = './missing.json';
    await expect(run()).rejects.toThrow('Unavailable publication');
  });
});
