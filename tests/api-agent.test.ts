import { describe, expect, it } from 'vitest';
import handler, { type MinimalResponse } from '../api/agent.ts';
import { SAMPLE_TRACE_FIXTURES } from '../src/entities/repro-trace/sample-traces.ts';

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

describe('/api/agent Real MCP 2025-03-26 Streamable HTTP & REST Endpoint', () => {
  it('returns discovery metadata and CORS headers on GET', async () => {
    const mock = createMockRes();
    await handler({ method: 'GET' }, mock.res);

    expect(mock.getStatus()).toBe(200);
    expect(mock.getHeaders()['Access-Control-Allow-Origin']).toBe('*');
    const data = mock.getBody() as Record<string, unknown>;
    expect(data.status).toBe('ok');
    expect(data.agent).toBe('ReproWeb Agent');
    expect(String(data.protocol)).toContain('WWAW MVP 0.3');
  });

  it('handles MCP initialize, notifications/initialized, and tools/list per MCP 2025-03-26', async () => {
    const initMock = createMockRes();
    await handler(
      { method: 'POST', body: { jsonrpc: '2.0', id: 1, method: 'initialize', params: {} } },
      initMock.res
    );
    expect(initMock.getStatus()).toBe(200);
    const initData = initMock.getBody() as { result: { protocolVersion: string; serverInfo: { name: string } } };
    expect(initData.result.protocolVersion).toBe('2025-03-26');
    expect(initData.result.serverInfo.name).toBe('reproweb-agent-mcp');

    const notifyMock = createMockRes();
    await handler(
      { method: 'POST', body: { jsonrpc: '2.0', method: 'notifications/initialized' } },
      notifyMock.res
    );
    expect(notifyMock.getStatus()).toBe(202);
    expect(notifyMock.isEnded()).toBe(true);

    const listMock = createMockRes();
    await handler(
      { method: 'POST', body: { jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} } },
      listMock.res
    );
    expect(listMock.getStatus()).toBe(200);
    const listData = listMock.getBody() as { result: { tools: Array<{ name: string }> } };
    expect(listData.result.tools.map((t) => t.name)).toEqual([
      'diagnose_and_synthesize_repro',
      'validate_wwaw_manifest',
      'verify_audit_seal',
    ]);
  });

  it('executes JSON-RPC 2.0 MCP tools/call with shared src/core/* pipeline and returns standard MCP content + SHA-256 seal', async () => {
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
      result: {
        content: Array<{ type: string; text: string }>;
        structuredContent: {
          auditRun: { verdict: string; totalRedactions: number; auditSealSha256: string; generatedSpec: string };
        };
        isError: boolean;
      };
    };
    expect(data.jsonrpc).toBe('2.0');
    expect(data.id).toBe('req-42');
    expect(data.result.isError).toBe(false);
    expect(data.result.content[0]?.type).toBe('text');
    expect(data.result.structuredContent.auditRun.verdict).toBe('APPROVED_CHECKPOINT');
    expect(data.result.structuredContent.auditRun.totalRedactions).toBeGreaterThanOrEqual(4);
    expect(data.result.structuredContent.auditRun.auditSealSha256).toMatch(/^[a-f0-9]{64}$/);
    expect(data.result.structuredContent.auditRun.generatedSpec).toContain('expect(observedCalls).toBe(1);');
  });

  it('returns JSON-RPC -32601 error on unknown MCP method or unknown tool', async () => {
    const mock = createMockRes();
    await handler(
      { method: 'POST', body: { jsonrpc: '2.0', id: 9, method: 'unknown/method' } },
      mock.res
    );
    const data = mock.getBody() as { error: { code: number } };
    expect(data.error.code).toBe(-32601);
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
