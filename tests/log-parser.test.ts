import { describe, expect, it } from 'vitest';
import handler, { type MinimalRequest, type MinimalResponse } from '../api/agent.ts';
import { parseRawBugLogToTrace } from '../src/core/log-parser.ts';

function invokeHandler(req: MinimalRequest) {
  let statusCode = 200;
  let body: unknown = null;
  const res: MinimalResponse = {
    status(code) {
      statusCode = code;
      return this;
    },
    setHeader() {},
    json(payload) {
      body = payload;
    },
    end() {},
  };
  return handler(req, res).then(() => ({ statusCode, body }));
}

describe('parseRawBugLogToTrace & dynamic POST /api/agent diagnosis', () => {
  it('parses arbitrary stack trace, selector, URL, and HTTP 500 into a structured ReproTrace', () => {
    const raw = `
      Page: https://billing.acme.test/checkout
      Clicked #submit-order and [data-testid="confirm-btn"]
      POST /api/orders 500 Internal Server Error
      TypeError: Cannot read properties of undefined (reading 'invoiceId')
    `;
    const trace = parseRawBugLogToTrace(raw);
    expect(trace.pageUrl).toBe('https://billing.acme.test/checkout');
    expect(trace.events.some((e) => e.kind === 'click' && e.selector === '#submit-order')).toBe(true);
    expect(
      trace.events.some((e) => e.kind === 'click' && e.selector === '[data-testid="confirm-btn"]')
    ).toBe(true);
    expect(
      trace.events.some((e) => e.kind === 'network' && e.method === 'POST' && e.url === '/api/orders' && e.status === 500)
    ).toBe(true);
    expect(trace.events.some((e) => e.kind === 'console_error' && e.message?.includes('TypeError'))).toBe(true);
  });

  it('synthesizes a tailored Playwright spec and redacts secrets when POST /api/agent receives raw errorLog via MCP tools/call', async () => {
    const { statusCode, body } = await invokeHandler({
      method: 'POST',
      body: {
        jsonrpc: '2.0',
        id: 42,
        method: 'tools/call',
        params: {
          name: 'diagnose_and_synthesize_repro',
          arguments: {
            url: 'https://billing.acme.test/invoices',
            errorLog:
              'Click #pay-now caused POST /api/charge 500 with Authorization Bearer sk-proj-99887766554433221100aabb',
          },
        },
      },
    });
    expect(statusCode).toBe(200);
    const rpc = body as {
      jsonrpc: string;
      id: number;
      result: {
        isError: boolean;
        structuredContent: { adversarialRounds: number; auditRun: { totalRedactions: number; generatedSpec: string } };
      };
    };
    expect(rpc.jsonrpc).toBe('2.0');
    expect(rpc.id).toBe(42);
    expect(rpc.result.isError).toBe(false);
    expect(rpc.result.structuredContent.adversarialRounds).toBe(1);
    expect(rpc.result.structuredContent.auditRun.totalRedactions).toBeGreaterThanOrEqual(1);
    expect(rpc.result.structuredContent.auditRun.generatedSpec).toContain('https://billing.acme.test/invoices');
    expect(rpc.result.structuredContent.auditRun.generatedSpec).toContain('#pay-now');
    expect(rpc.result.structuredContent.auditRun.generatedSpec).toContain('failedResponses');
    expect(rpc.result.structuredContent.auditRun.generatedSpec).not.toContain('sk-proj-99887766554433221100aabb');
  });
});
