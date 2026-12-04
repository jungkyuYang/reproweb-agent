import type { CausalSummary } from '../core/trace-schema.ts';

export type LlmProviderId = 'sandbox_fallback' | 'mozilla_otari' | 'openai' | 'anthropic' | 'gemini';

export interface ByokConfig {
  provider: LlmProviderId;
  model: string;
  apiKey: string;
  baseUrl?: string;
}

export interface RemediationAdvice {
  providerUsed: LlmProviderId;
  modelUsed: string;
  rootCause: string;
  recommendedFix: string;
  fallbackReason?: string;
}

export const DEFAULT_BYOK_CONFIG: ByokConfig = {
  provider: 'sandbox_fallback',
  model: 'deterministic-sandbox-v1',
  apiKey: '',
  baseUrl: 'https://api.otari.mozilla.ai/v1',
};

function buildDeterministicAdvice(
  summary: CausalSummary,
  fallbackReason?: string
): RemediationAdvice {
  const dup = summary.duplicateRequests[0];
  if (dup) {
    return {
      providerUsed: 'sandbox_fallback',
      modelUsed: 'deterministic-sandbox-v1',
      rootCause: `Duplicate ${dup.method} ${dup.url} (${dup.count}x within ${summary.windowMs}ms) triggered a race condition (HTTP ${summary.primaryFailure?.status ?? 'error'}).`,
      recommendedFix:
        'Guard the submit handler with an in-flight ref lock (useRef) and attach a deterministic Idempotency-Key header per checkout attempt.',
      fallbackReason,
    };
  }

  if (summary.primaryFailure?.kind === 'network' && summary.primaryFailure.status === 401) {
    return {
      providerUsed: 'sandbox_fallback',
      modelUsed: 'deterministic-sandbox-v1',
      rootCause: `Concurrent HTTP 401 responses on ${summary.primaryFailure.url ?? 'API endpoint'} without a single-flight token refresh mutex.`,
      recommendedFix:
        'Serialize token refresh through a shared single-flight promise queue and replay queued requests once with the refreshed token.',
      fallbackReason,
    };
  }

  return {
    providerUsed: 'sandbox_fallback',
    modelUsed: 'deterministic-sandbox-v1',
    rootCause:
      summary.primaryFailure?.message ??
      'Unhandled client-side exception triggered immediately after user interaction.',
    recommendedFix:
      'Add defensive null-guards around lazily mounted DOM/module references and enforce regression coverage with the generated Playwright spec.',
    fallbackReason,
  };
}

export async function requestRemediationAdvice(
  summary: CausalSummary,
  config: ByokConfig
): Promise<RemediationAdvice> {
  if (config.provider === 'sandbox_fallback' || !config.apiKey.trim()) {
    return buildDeterministicAdvice(
      summary,
      config.provider === 'sandbox_fallback'
        ? undefined
        : 'No API key provided — executed safely in deterministic sandbox fallback mode.'
    );
  }

  // Only masked CausalSummary is ever sent to an external BYOK endpoint.
  const prompt = [
    'You are a concise frontend debugging specialist.',
    'Return strict JSON: {"rootCause":"...","recommendedFix":"..."}',
    `Masked causal summary: ${JSON.stringify(summary)}`,
  ].join('\n');

  try {
    if (config.provider === 'openai' || config.provider === 'mozilla_otari') {
      const endpoint =
        config.provider === 'mozilla_otari'
          ? `${(config.baseUrl || 'https://api.otari.mozilla.ai/v1').replace(/\/$/, '')}/chat/completions`
          : 'https://api.openai.com/v1/chat/completions';

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${config.apiKey.trim()}`,
        },
        body: JSON.stringify({
          model: config.model || 'gpt-4o-mini',
          temperature: 0.1,
          messages: [{ role: 'user', content: prompt }],
        }),
      });

      if (!res.ok) {
        return buildDeterministicAdvice(
          summary,
          `BYOK endpoint returned HTTP ${res.status}; fell back cleanly to deterministic sandbox.`
        );
      }

      const data = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const raw = data.choices?.[0]?.message?.content ?? '';
      const parsed = JSON.parse(raw) as { rootCause?: string; recommendedFix?: string };
      if (parsed.rootCause && parsed.recommendedFix) {
        return {
          providerUsed: config.provider,
          modelUsed: config.model || 'gpt-4o-mini',
          rootCause: parsed.rootCause,
          recommendedFix: parsed.recommendedFix,
        };
      }
    }

    if (config.provider === 'gemini') {
      const model = config.model || 'gemini-2.0-flash';
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(config.apiKey.trim())}`;
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { temperature: 0.1, responseMimeType: 'application/json' },
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        };
        const raw = data.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
        const parsed = JSON.parse(raw) as { rootCause?: string; recommendedFix?: string };
        if (parsed.rootCause && parsed.recommendedFix) {
          return {
            providerUsed: 'gemini',
            modelUsed: model,
            rootCause: parsed.rootCause,
            recommendedFix: parsed.recommendedFix,
          };
        }
      }
    }

    return buildDeterministicAdvice(
      summary,
      `Provider "${config.provider}" response was non-JSON or CORS-restricted in browser; used deterministic sandbox fallback.`
    );
  } catch {
    return buildDeterministicAdvice(
      summary,
      'Network/CORS error calling external BYOK endpoint; safely completed via deterministic sandbox fallback.'
    );
  }
}
