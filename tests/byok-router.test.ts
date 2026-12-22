import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CausalSummary } from '../src/entities/repro-trace/trace-schema.ts';
import {
  ByokSetupError,
  DEFAULT_MODELS,
  requestRemediationAdvice,
  validateRouterBaseUrl,
} from '../src/features/agent-runtime/byok-router.ts';

const SAMPLE_SUMMARY: CausalSummary = {
  traceId: 'byok-test-001',
  pageUrl: 'https://shop.example/checkout',
  windowMs: 120,
  primaryFailure: {
    id: 'ev-2',
    timestampMs: 1000,
    kind: 'network',
    method: 'POST',
    url: '/api/checkout',
    status: 409,
    message: 'Duplicate order',
  },
  duplicateRequests: [{ method: 'POST', url: '/api/checkout', count: 2 }],
  causalEvents: [],
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('BYOK router WWAW MVP 0.3 compliance & multi-provider reliability', () => {
  it('switches default model when sandbox model is left selected, uses custom Otari baseUrl, and omits response_format for open-weight compatibility', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        choices: [
          {
            message: {
              content:
                '```json\n{"rootCause":"Missing idempotency lock","recommendedFix":"Add useRef submit guard"}\n```',
            },
          },
        ],
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const advice = await requestRemediationAdvice(SAMPLE_SUMMARY, {
      provider: 'mozilla_otari',
      model: 'deterministic-sandbox-v1',
      apiKey: 'otari-test-key',
      baseUrl: 'https://eu.api.otari.ai/api/v1/',
    });

    expect(advice.providerUsed).toBe('mozilla_otari');
    expect(advice.modelUsed).toBe(DEFAULT_MODELS.mozilla_otari);
    expect(advice.rootCause).toBe('Missing idempotency lock');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe('https://eu.api.otari.ai/api/v1/chat/completions');
    const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
    expect(body.model).toBe(DEFAULT_MODELS.mozilla_otari);
    expect(body.response_format).toBeUndefined();
  });

  it('calls Anthropic Messages API with browser-access header and parses JSON response', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        content: [{ text: '{"rootCause":"Double submit race","recommendedFix":"Disable button while pending"}' }],
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const advice = await requestRemediationAdvice(SAMPLE_SUMMARY, {
      provider: 'anthropic',
      model: '',
      apiKey: 'ant-test-key',
    });

    expect(advice.providerUsed).toBe('anthropic');
    expect(advice.modelUsed).toBe(DEFAULT_MODELS.anthropic);
    expect(advice.recommendedFix).toContain('Disable button');
    expect(fetchMock.mock.calls[0]?.[1]?.headers).toMatchObject({
      'anthropic-dangerous-direct-browser-access': 'true',
    });
  });

  it('sends Gemini API key strictly in x-goog-api-key header (NEVER in URL) and throws ByokSetupError on HTTP 500', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: false, status: 500 });
    vi.stubGlobal('fetch', fetchMock);

    await expect(
      requestRemediationAdvice(SAMPLE_SUMMARY, {
        provider: 'gemini',
        model: 'deterministic-sandbox-v1',
        apiKey: 'gem-secret-key-xyz',
      })
    ).rejects.toThrow(ByokSetupError);

    const calledUrl = String(fetchMock.mock.calls[0]?.[0]);
    expect(calledUrl).not.toContain('key=');
    expect(calledUrl).not.toContain('gem-secret-key-xyz');
    expect(fetchMock.mock.calls[0]?.[1]?.headers).toMatchObject({
      'x-goog-api-key': 'gem-secret-key-xyz',
    });
  });

  it('rejects missing key in BYOK mode and rejects unsafe Router Base URLs', async () => {
    await expect(
      requestRemediationAdvice(SAMPLE_SUMMARY, {
        provider: 'openai',
        model: 'gpt-4o-mini',
        apiKey: '   ',
      })
    ).rejects.toThrow(ByokSetupError);

    expect(() => validateRouterBaseUrl('http://169.254.169.254/latest')).toThrow(ByokSetupError);
    expect(() => validateRouterBaseUrl('javascript:alert(1)')).toThrow(ByokSetupError);
  });
});
