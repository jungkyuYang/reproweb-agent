import { describe, expect, it } from 'vitest';
import handler, { type MinimalResponse } from '../api/agent.ts';
import { validatePeerUrl } from '../src/core/a2a-inspector.ts';
import { generatePlaywrightSpec } from '../src/core/playwright-gen.ts';

function createMockRes() {
  let statusCode = 200;
  let body: unknown = null;
  const res: MinimalResponse = {
    status(code: number) {
      statusCode = code;
      return res;
    },
    setHeader() {},
    json(payload: unknown) {
      body = payload;
    },
    end() {},
  };
  return { res, getStatus: () => statusCode, getBody: () => body };
}

describe('Security Hardening & Red-Team Guards', () => {
  it('blocks unsafe URL schemes and private/link-local SSRF targets in A2A inspector', () => {
    expect(() => validatePeerUrl('javascript:alert(1)')).toThrow(/unsafe protocol/i);
    expect(() => validatePeerUrl('file:///etc/passwd')).toThrow(/unsafe protocol/i);
    expect(() => validatePeerUrl('http://169.254.169.254/latest/meta-data')).toThrow(/unsafe protocol|private/i);
    expect(() => validatePeerUrl('https://169.254.169.254')).toThrow(/private/i);
    expect(validatePeerUrl('https://reproweb-agent.vercel.app')).toBe(
      'https://reproweb-agent.vercel.app/.well-known/agent-card.json'
    );
  });

  it('escapes newlines and quotes to prevent code injection in generated Playwright specs', () => {
    const spec = generatePlaywrightSpec({
      traceId: "evil');\nprocess.exit(1);//",
      pageUrl: 'https://shop.example.com/checkout',
      primaryFailure: null,
      windowMs: 2500,
      causalEvents: [],
      duplicateRequests: [],
    });

    expect(spec).not.toContain('\nprocess.exit(1)');
    expect(spec).toContain("\\nprocess.exit(1)");
  });

  it('returns 400 on malformed JSON and 413 on oversized payloads in /api/agent', async () => {
    const badJson = createMockRes();
    await handler({ method: 'POST', body: '{not-valid-json' }, badJson.res);
    expect(badJson.getStatus()).toBe(400);

    const huge = createMockRes();
    await handler({ method: 'POST', body: 'x'.repeat(120_000) }, huge.res);
    expect(huge.getStatus()).toBe(413);

    const manyEvents = createMockRes();
    const events = Array.from({ length: 250 }, (_, i) => ({
      id: `e${i}`,
      timestampMs: i,
      kind: 'click',
      selector: '#btn',
    }));
    await handler(
      { method: 'POST', body: { trace: { traceId: 'flood', pageUrl: 'https://a.com', capturedAt: '', events } } },
      manyEvents.res
    );
    expect(manyEvents.getStatus()).toBe(413);
  });
});
