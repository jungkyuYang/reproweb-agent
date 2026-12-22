import { describe, expect, it } from 'vitest';
import manifestJson from '../public/agent-manifest.json';
import networkJson from '../public/reproweb.network.json';
import { validateOpenAgenticBundle } from '../src/entities/repro-trace/spec-validator.js';
import { detectByokPatchFromKey, runAgentChatTurn } from '../src/features/agent-runtime/agent-chat.js';
import { DEFAULT_BYOK_CONFIG } from '../src/features/agent-runtime/byok-router.js';

describe('WWAW 0.3 grounded site actions & browser-direct agent chat runtime', () => {
  it('validates published manifest actions.agentTools and website_* network tools', () => {
    const check = validateOpenAgenticBundle({
      manifest: manifestJson as unknown as Record<string, unknown>,
      network: networkJson as unknown as Record<string, unknown>,
    });
    expect(check.pass).toBe(true);
    const agentTools = (manifestJson as { actions?: { agentTools?: string[] } }).actions?.agentTools ?? [];
    expect(agentTools).toContain('diagnose_browser_trace');
    expect(agentTools).toContain('verify_audit_seal');
  });

  it('auto-detects provider and router base URL from API key prefixes including Otari US/EU', () => {
    expect(detectByokPatchFromKey('otk_demo_12345', DEFAULT_BYOK_CONFIG)).toMatchObject({
      provider: 'mozilla_otari',
      baseUrl: 'https://api.otari.ai/api/v1',
      model: 'alibaba/qwen3.8-flash',
    });
    expect(detectByokPatchFromKey('otk_v1_eu_demo_12345', DEFAULT_BYOK_CONFIG)).toMatchObject({
      provider: 'mozilla_otari',
      baseUrl: 'https://eu.api.otari.ai/api/v1',
      model: 'alibaba/qwen3.8-flash',
    });
    expect(detectByokPatchFromKey('sk-ant-demo123', DEFAULT_BYOK_CONFIG)).toMatchObject({
      provider: 'anthropic',
      baseUrl: 'https://api.anthropic.com/v1',
    });
    expect(detectByokPatchFromKey('AIzaSyDemo123456', DEFAULT_BYOK_CONFIG)).toMatchObject({
      provider: 'gemini',
      baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    });
    expect(detectByokPatchFromKey('sk-demo123', DEFAULT_BYOK_CONFIG)).toMatchObject({
      provider: 'openai',
      baseUrl: 'https://api.openai.com/v1',
    });
  });

  it('runs a free sandbox chat turn locally with zero network requests', async () => {
    let networkCalls = 0;
    const mockFetch: typeof fetch = async () => {
      networkCalls += 1;
      throw new Error('Unexpected network call in sandbox mode');
    };
    const res = await runAgentChatTurn({
      userMessage: 'Please diagnose the checkout race condition.',
      byok: DEFAULT_BYOK_CONFIG,
      fetchImpl: mockFetch,
    });
    expect(networkCalls).toBe(0);
    expect(res.providerUsed).toBe('sandbox_fallback');
    expect(res.toolCalls).toHaveLength(1);
    expect(res.toolCalls[0]?.name).toBe('website_diagnose_browser_trace');
    expect(res.latestRun?.auditRun.verdict).toBe('APPROVED_CHECKPOINT');
    expect(res.reply).toContain('APPROVED_CHECKPOINT');
  });

  it('sends published repro_front_man instructions directly to Otari, executes grounded tool, and never contacts /api/agent', async () => {
    const requests: Array<{ url: string; headers: Record<string, string>; body: Record<string, unknown> }> = [];
    let turn = 0;
    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      expect(url).toBe('https://api.otari.ai/api/v1/chat/completions');
      const headers = (init?.headers ?? {}) as Record<string, string>;
      const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      requests.push({ url, headers, body });
      turn += 1;

      if (turn === 1) {
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  role: 'assistant',
                  content: null,
                  tool_calls: [
                    {
                      id: 'call_diag_1',
                      type: 'function',
                      function: {
                        name: 'website_diagnose_browser_trace',
                        arguments: JSON.stringify({ scenario: 'checkout_race' }),
                      },
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                role: 'assistant',
                content: 'Diagnosis complete with zero leaks and a verified SHA-256 audit seal.',
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    };

    const res = await runAgentChatTurn({
      userMessage: 'This is an automated check of this site. Please use one of your tools to help me.',
      byok: {
        provider: 'mozilla_otari',
        model: 'openai/gpt-4o-mini',
        apiKey: 'otk_standin_fake_key_for_test',
        baseUrl: 'https://api.otari.ai/api/v1',
      },
      fetchImpl: mockFetch,
    });

    expect(requests).toHaveLength(2);
    expect(requests[0]?.headers.Authorization).toBe('Bearer otk_standin_fake_key_for_test');
    const firstMessages = requests[0]?.body.messages as Array<{ role: string; content: string }>;
    expect(firstMessages[0]?.role).toBe('system');
    expect(firstMessages[0]?.content).toContain('Keep raw_trace strictly inside sly_data');

    const secondMessages = requests[1]?.body.messages as Array<{ role: string; name?: string; content: string }>;
    const toolReply = secondMessages.find((m) => m.role === 'tool');
    expect(toolReply?.name).toBe('website_diagnose_browser_trace');
    expect(JSON.parse(toolReply!.content)).toMatchObject({
      ok: true,
      verdict: 'APPROVED_CHECKPOINT',
      unmaskedLeaks: 0,
    });

    expect(res.toolCalls).toHaveLength(1);
    expect(res.reply).toContain('Diagnosis complete');
  });
});
