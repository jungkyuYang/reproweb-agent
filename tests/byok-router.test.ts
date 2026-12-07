import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CausalSummary } from '../src/core/trace-schema.ts';
import { DEFAULT_MODELS, requestRemediationAdvice } from '../src/runtime/byok-router.ts';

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

describe('BYOK router multi-provider reliability', () => {
  it('switches default model when sandbox model is left selected and strips markdown JSON fences for OpenAI/Otari', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        choices: [
          {
            message: {
              content: '```json\n{"rootCause":"Missing idempotency lock","recommendedFix":"Add useRef submit guard"}\n```',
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
    });

    expect(advice.providerUsed).toBe('mozilla_otari');
    expect(advice.modelUsed).toBe(DEFAULT_MODELS.mozilla_otari);
    expect(advice.rootCause).toBe('Missing idempotency lock');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
    expect(body.model).toBe(DEFAULT_MODELS.mozilla_otari);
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

  it('calls Gemini generateContent API and falls back cleanly on HTTP 500', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: false, status: 500 });
    vi.stubGlobal('fetch', fetchMock);

    const advice = await requestRemediationAdvice(SAMPLE_SUMMARY, {
      provider: 'gemini',
      model: 'deterministic-sandbox-v1',
      apiKey: 'gem-test-key',
    });

    expect(advice.providerUsed).toBe('sandbox_fallback');
    expect(advice.fallbackReason).toBeTruthy();
  });
});
