import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import handler, { type MinimalResponse } from '../api/agent.ts';
import { validatePeerUrl } from '../src/entities/repro-trace/a2a-inspector.ts';
import { generatePlaywrightSpec } from '../src/entities/repro-trace/playwright-gen.ts';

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

  it('blocks SSRF metadata X-LLM-Base-Url probes (400), handles A2A message/send zero-leak, and preserves artifact version parity', async () => {
    const ssrf = createMockRes();
    await handler(
      {
        method: 'POST',
        headers: {
          'x-llm-provider': 'openai',
          'x-llm-api-key': 'sk-test-fake-key-for-ssrf-check',
          'x-llm-base-url': 'http://169.254.169.254/latest/meta-data',
        },
        body: {
          trace: {
            traceId: 'ssrf-test',
            pageUrl: 'https://demo.example.com/checkout',
            capturedAt: new Date().toISOString(),
            events: [{ id: 'e1', timestampMs: 1000, kind: 'click', selector: '#pay' }],
          },
        },
      },
      ssrf.res
    );
    expect(ssrf.getStatus()).toBe(400);

    const a2a = createMockRes();
    await handler(
      {
        method: 'POST',
        body: {
          jsonrpc: '2.0',
          id: 'a2a-1',
          method: 'message/send',
          params: {
            message: {
              role: 'user',
              parts: [{ type: 'text', text: 'POST https://shop.example/api/pay -> 500 Bearer sk-proj-1234567890abcdefghij' }],
            },
          },
        },
      },
      a2a.res
    );
    expect(a2a.getStatus()).toBe(200);
    const a2aJson = JSON.stringify(a2a.getBody());
    expect(a2aJson).toContain('completed');
    expect(a2aJson).not.toContain('sk-proj-1234567890abcdefghij');

    const root = resolve(process.cwd());
    const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'));
    const mcp = JSON.parse(readFileSync(resolve(root, 'public/agent-mcp.json'), 'utf8'));
    const card = JSON.parse(readFileSync(resolve(root, 'public/.well-known/agent-card.json'), 'utf8'));
    expect(mcp.server.version).toBe(pkg.version);
    expect(card.version).toBe(pkg.version);

    // MCP tools/list runtime schema must stay 1-for-1 synchronized with public/agent-mcp.json
    const listRes = createMockRes();
    await handler({ method: 'POST', body: { jsonrpc: '2.0', id: 'list-1', method: 'tools/list' } }, listRes.res);
    expect(listRes.getStatus()).toBe(200);
    const runtimeTools = ((listRes.getBody() as { result?: { tools?: Array<{ name: string; inputSchema?: { required?: string[] } }> } }).result?.tools) || [];
    expect(runtimeTools.map((t) => t.name)).toEqual(mcp.tools.map((t: { name: string }) => t.name));
    for (const staticTool of mcp.tools as Array<{ name: string; inputSchema?: { required?: string[] } }>) {
      const rt = runtimeTools.find((t) => t.name === staticTool.name);
      expect(rt?.inputSchema?.required ?? []).toEqual(staticTool.inputSchema?.required ?? []);
    }
  });

  it('redacts PEM private keys and modern 2026 AI/SaaS provider keys in parity with ReproSnap sanitizer', async () => {
    const res = createMockRes();
    await handler(
      {
        method: 'POST',
        body: {
          jsonrpc: '2.0',
          id: 'modern-keys-1',
          method: 'tools/call',
          params: {
            name: 'diagnose_and_synthesize_repro',
            arguments: {
              url: 'https://shop.example.com/checkout',
              errorLog: [
                'Click [data-testid="pay-submit"] POST /api/pay 500',
                '-----BEGIN RSA PRIVATE KEY-----\nMIIEpAIBAAKCAQEAzFAKEKEYDATA1234567890\n-----END RSA PRIVATE KEY-----',
                'pplx-1234567890abcdefghijklmnop',
                'xai-9876543210zyxwvutsrqponmlk',
                'lin_api_AbCdEfGhIjKlMnOpQrStUvWxYz',
                'sbp_1234567890abcdef1234567890',
                'sb_secret_AbCdEfGhIjKlMnOpQrStUvWx',
                're_1234567890AbCdEfGhIjKlMnOp',
              ].join(' '),
            },
          },
        },
      },
      res.res
    );
    expect(res.getStatus()).toBe(200);
    const wire = JSON.stringify(res.getBody());
    expect(wire).toContain('APPROVED_CHECKPOINT');
    for (const leaked of [
      'MIIEpAIBAAKCAQEAzFAKEKEYDATA1234567890',
      'pplx-1234567890',
      'xai-9876543210',
      'lin_api_AbCdEfGh',
      'sbp_1234567890',
      'sb_secret_AbCdEfGh',
      're_1234567890',
    ]) {
      expect(wire).not.toContain(leaked);
    }
  });
});
