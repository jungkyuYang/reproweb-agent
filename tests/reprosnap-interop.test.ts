import { describe, expect, it } from 'vitest';
import handler, { type MinimalResponse } from '../api/agent.ts';

function createMockRes() {
  const headers: Record<string, string> = {};
  let statusCode = 200;
  let body: unknown = null;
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
    end() {},
  };
  return { res, getStatus: () => statusCode, getBody: () => body, getHeaders: () => headers };
}

describe('ReproSnap v0.3.3 -> ReproWeb Agent MCP Interoperability', () => {
  it('ingests a realistic ReproSnap bug report log via JSON-RPC 2.0 MCP, redacts all secrets, and seals a Playwright spec', async () => {
    const reproSnapMarkdown = [
      '# ReproSnap Bug Context',
      'URL: https://shop.example.com/checkout',
      '1. click [data-testid="apply-coupon"]',
      '2. click [data-testid="pay-submit"]',
      'POST https://api.example.com/v1/pay -> 500 Internal Server Error',
      'Authorization: Bearer sk-proj-11223344556677889900aabb',
      'User: buyer@example.com | Token: eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJ1c2VyIjoiMSJ9.abc1234567890',
    ].join('\n');

    const mock = createMockRes();
    await handler(
      {
        method: 'POST',
        body: {
          jsonrpc: '2.0',
          id: 'reprosnap-interop-1',
          method: 'tools/call',
          params: {
            name: 'diagnose_and_synthesize_repro',
            arguments: {
              url: 'https://shop.example.com/checkout',
              errorLog: reproSnapMarkdown,
            },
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
        isError: boolean;
        content: Array<{ type: string; text: string }>;
        structuredContent: {
          adversarialRounds: number;
          auditRun: {
            verdict: string;
            totalRedactions: number;
            auditSealSha256: string;
            generatedSpec: string;
          };
        };
      };
    };

    expect(data.jsonrpc).toBe('2.0');
    expect(data.id).toBe('reprosnap-interop-1');
    expect(data.result.isError).toBe(false);
    expect(data.result.content[0]?.type).toBe('text');
    expect(data.result.structuredContent.auditRun.verdict).toBe('APPROVED_CHECKPOINT');
    expect(data.result.structuredContent.auditRun.auditSealSha256).toMatch(/^[a-f0-9]{64}$/);
    expect(data.result.structuredContent.auditRun.totalRedactions).toBeGreaterThanOrEqual(2);

    const spec = data.result.structuredContent.auditRun.generatedSpec;
    expect(spec).toContain('import { test, expect } from');
    expect(spec).toContain('apply-coupon');
    expect(spec).toContain('pay-submit');
    // Zero-Leak guarantee: none of the raw secrets appear in the generated Playwright test
    expect(spec).not.toContain('sk-proj-');
    expect(spec).not.toContain('buyer@example.com');
    expect(spec).not.toContain('eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9');
  });
});
