import { describe, expect, it } from 'vitest';
import handler, { type MinimalResponse } from '../api/agent.ts';
import { SAMPLE_TRACE_FIXTURES } from '../src/fixtures/sample-traces.ts';

function createMockRes() {
  const headers: Record<string, string> = {};
  let statusCode = 200;
  let body: unknown = null;
  let ended = false;

  const res: MinimalResponse = {
    status(code: number) {
      statusCode = code;
      return res;
    },
    setHeader(name: string, value: string) {
      headers[name] = value;
    },
    json(payload: unknown) {
      body = payload;
    },
    end() {
      ended = true;
    },
  };

  return { res, getStatus: () => statusCode, getBody: () => body, getHeaders: () => headers, isEnded: () => ended };
}

describe('/api/agent MCP & A2A Serverless Endpoint', () => {
  it('returns discovery metadata and CORS headers on GET', async () => {
    const mock = createMockRes();
    await handler({ method: 'GET' }, mock.res);

    expect(mock.getStatus()).toBe(200);
    expect(mock.getHeaders()['Access-Control-Allow-Origin']).toBe('*');
    const data = mock.getBody() as Record<string, unknown>;
    expect(data.status).toBe('ok');
    expect(data.agent).toBe('ReproWeb Agent');
  });

  it('executes JSON-RPC 2.0 MCP call and returns adversarial Round 2 APPROVED_CHECKPOINT', async () => {
    const mock = createMockRes();
    const trace = SAMPLE_TRACE_FIXTURES[0]?.trace;
    await handler(
      {
        method: 'POST',
        body: {
          jsonrpc: '2.0',
          id: 'req-42',
          method: 'tools/call',
          params: {
            name: 'diagnose_and_synthesize_repro',
            arguments: { trace },
          },
        },
      },
      mock.res
    );

    expect(mock.getStatus()).toBe(200);
    const data = mock.getBody() as {
      jsonrpc: string;
      id: string;
      result: { adversarialRounds: number; auditRun: { verdict: string; totalRedactions: number } };
    };
    expect(data.jsonrpc).toBe('2.0');
    expect(data.id).toBe('req-42');
    expect(data.result.adversarialRounds).toBe(2);
    expect(data.result.auditRun.verdict).toBe('APPROVED_CHECKPOINT');
    expect(data.result.auditRun.totalRedactions).toBeGreaterThanOrEqual(4);
  });

  it('sets security headers and rejects unsupported methods (405) and malformed JSON (400)', async () => {
    const putMock = createMockRes();
    await handler({ method: 'PUT' }, putMock.res);
    expect(putMock.getStatus()).toBe(405);
    expect(putMock.getHeaders()['X-Content-Type-Options']).toBe('nosniff');
    expect(putMock.getHeaders()['Cache-Control']).toBe('no-store');

    const badJsonMock = createMockRes();
    await handler({ method: 'POST', body: '{not-valid-json' }, badJsonMock.res);
    expect(badJsonMock.getStatus()).toBe(400);
  });

  it('enforces 100KB payload limit and 200-event ceiling with HTTP 413', async () => {
    const bigPayloadMock = createMockRes();
    await handler({ method: 'POST', body: JSON.stringify({ errorLog: 'x'.repeat(110_000) }) }, bigPayloadMock.res);
    expect(bigPayloadMock.getStatus()).toBe(413);

    const manyEventsMock = createMockRes();
    const events = Array.from({ length: 201 }, (_, i) => ({
      id: `ev-${i}`,
      timestampMs: 1000 + i,
      kind: 'click',
      selector: '#btn',
    }));
    await handler(
      {
        method: 'POST',
        body: { trace: { traceId: 'too-many', pageUrl: 'https://example.com', capturedAt: '2026-12-08T00:00:00Z', events } },
      },
      manyEventsMock.res
    );
    expect(manyEventsMock.getStatus()).toBe(413);
  });
});
