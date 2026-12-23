import { describe, it, expect } from 'vitest';
import handler, { type MinimalRequest, type MinimalResponse } from '../api/agent.js';
import { isBlockedPrivateHost } from '../src/shared/lib/url-security.js';
import { fetchAndInspectA2APeer } from '../src/entities/repro-trace/a2a-inspector.js';
import { parseRawBugLogToTrace } from '../src/entities/repro-trace/log-parser.js';

function createMockRes() {
  let statusCode = 200;
  let jsonPayload: unknown = undefined;
  const headers: Record<string, string> = {};
  const res: MinimalResponse = {
    status(code: number) {
      statusCode = code;
      return res;
    },
    setHeader(name: string, value: string) {
      headers[name.toLowerCase()] = value;
    },
    json(payload: unknown) {
      jsonPayload = payload;
    },
    end() {},
  };
  return { res, getStatus: () => statusCode, getJson: () => jsonPayload, headers };
}

describe('Cycle 6-L SSRF, API, A2A, and Log-Parser hardening', () => {
  it('blocks shorthand IPv4, octal/hex IPv4, out-of-range IPv4, and expanded IPv6 loopback', () => {
    for (const badHost of [
      '127.1',
      '127.0.1',
      '10.1',
      '0177.0.0.1',
      '0x7f.0.0.1',
      '169.254.43518',
      '999.1.1.1',
      '0:0:0:0:0:0:0:1',
      '::0001',
      '0:0:0:0:0:0:0:0',
    ]) {
      expect(isBlockedPrivateHost(badHost, false), `expected ${badHost} to be blocked`).toBe(true);
    }
    expect(isBlockedPrivateHost('8.8.8.8', false)).toBe(false);
    expect(isBlockedPrivateHost('api.openai.com', false)).toBe(false);
  });

  it('rejects DELETE on ?demo=checkout with 405, sets security headers, and clamps extreme windowMs', async () => {
    const mockDel = createMockRes();
    await handler({ method: 'DELETE', url: '/api/agent?demo=checkout&attempt=1' } as MinimalRequest, mockDel.res);
    expect(mockDel.getStatus()).toBe(405);
    expect(mockDel.headers['x-frame-options']).toBe('DENY');
    expect(mockDel.headers['referrer-policy']).toBe('no-referrer');

    const mockPost = createMockRes();
    await handler(
      {
        method: 'POST',
        url: '/api/agent',
        body: { windowMs: 999999999 },
      } as MinimalRequest,
      mockPost.res
    );
    expect(mockPost.getStatus()).toBe(200);
    const out = mockPost.getJson() as { causalSummary?: { windowMs?: number } };
    expect(out.causalSummary?.windowMs).toBe(60_000);
  });

  it('rejects non-object JSON from A2A peer agent-card cleanly', async () => {
    const fakeFetch = (async () =>
      new Response('null', { status: 200, headers: { 'Content-Type': 'application/json' } })) as unknown as typeof fetch;
    await expect(fetchAndInspectA2APeer('https://peer.example.com', fakeFetch)).rejects.toThrow(
      /expected a JSON object/i
    );
  });

  it('captures PEM private key and modern 2026 provider key lines in raw log parsing for masking audit', () => {
    const trace = parseRawBugLogToTrace(
      'GROQ_KEY=gsk_1234567890abcdef1234567890\n-----BEGIN PRIVATE KEY-----\nPOST /api/run 500'
    );
    const consoleMsgs = trace.events.filter((e) => e.kind === 'console_error').map((e) => e.message || '');
    expect(consoleMsgs.some((m) => m.includes('gsk_1234567890'))).toBe(true);
    expect(consoleMsgs.some((m) => m.includes('BEGIN PRIVATE KEY'))).toBe(true);
  });
});
