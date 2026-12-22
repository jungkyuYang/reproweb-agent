import { describe, expect, it } from 'vitest';
import handler, { type MinimalRequest, type MinimalResponse } from '../api/agent.ts';
import { applySimulatedTamper } from '../src/entities/repro-trace/audit-seal.ts';
import { parseRawBugLogToTrace } from '../src/entities/repro-trace/log-parser.ts';
import { buildPrProofMarkdown } from '../src/features/agent-runtime/browser-io.ts';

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

  it('parses native ReproSnap Markdown format (`[fetch] POST 500` URL, backticked `#id`, and `[console.error]`) and tampers specs deterministically', () => {
    const reproSnapMd = [
      '# Bug Reproduction Bundle (ReproSnap v0.3.3)',
      '- **URL**: https://shop.example.com/checkout',
      '## 1. Console & Runtime Errors (1)',
      '1. `[console.error]` Payment widget crashed without Error prefix',
      '## 2. Failed Network Requests (1)',
      '1. `[fetch] POST 500` https://api.example.com/v1/checkout (142ms)',
      '## 3. Interaction Trail (1 step)',
      '1. Click `#pay-submit` ("Pay Now")',
    ].join('\n');

    const trace = parseRawBugLogToTrace(reproSnapMd);
    expect(trace.events.some((e) => e.kind === 'click' && e.selector === '#pay-submit')).toBe(true);
    expect(
      trace.events.some(
        (e) =>
          e.kind === 'network' &&
          e.method === 'POST' &&
          e.status === 500 &&
          e.url === 'https://api.example.com/v1/checkout'
      )
    ).toBe(true);
    expect(trace.events.some((e) => e.kind === 'console_error' && e.message?.includes('[console.error]'))).toBe(true);

    const tampered = applySimulatedTamper('expect(observedCalls).toBe(1);');
    expect(tampered).toContain('expect(observedCalls).toBe(999);');
  });

  it('builds a concise shareable PR Proof Markdown summary with SHA-256 seal prefix', () => {
    const md = buildPrProofMarkdown({
      runId: 'run-42',
      verdict: 'APPROVED_CHECKPOINT',
      totalRedactions: 3,
      unmaskedSecretCount: 0,
      durationMs: 18,
      auditSealSha256: 'abcdef0123456789fedcba9876543210',
      rootCause: 'Missing idempotency guard on checkout button',
    });
    expect(md).toContain('APPROVED_CHECKPOINT');
    expect(md).toContain('`3` secret(s)');
    expect(md).toContain('`0` unmasked leaks');
    expect(md).toContain('`abcdef0123456789…`');
    expect(md).toContain('Missing idempotency guard on checkout button');
  });
});
