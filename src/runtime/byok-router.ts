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
  specCode?: string;
  fallbackReason?: string;
}

export class ByokSetupError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ByokSetupError';
  }
}

export const OTARI_PRESET_URLS = [
  { label: 'Mozilla Otari US (api.otari.ai)', url: 'https://api.otari.ai/api/v1' },
  { label: 'Mozilla Otari EU (eu.api.otari.ai)', url: 'https://eu.api.otari.ai/api/v1' },
] as const;

export const DEFAULT_BYOK_CONFIG: ByokConfig = {
  provider: 'sandbox_fallback',
  model: 'deterministic-sandbox-v1',
  apiKey: '',
  baseUrl: 'https://api.otari.ai/api/v1',
};

export const DEFAULT_MODELS: Record<LlmProviderId, string> = {
  sandbox_fallback: 'deterministic-sandbox-v1',
  mozilla_otari: 'openai/gpt-4o-mini',
  openai: 'gpt-4o-mini',
  anthropic: 'claude-3-5-haiku-latest',
  gemini: 'gemini-2.0-flash',
};

export function validateRouterBaseUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim().replace(/\/$/, '');
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new ByokSetupError('Invalid Router Base URL. Enter a valid https:// endpoint (e.g. https://api.otari.ai/api/v1).');
  }
  const isLocalDev =
    parsed.protocol === 'http:' && (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1');
  if (parsed.protocol !== 'https:' && !isLocalDev) {
    throw new ByokSetupError('Router Base URL must use https:// (or http://localhost in local development).');
  }
  if (/^(169\.254\.|10\.|192\.168\.|0\.0\.0\.0)/.test(parsed.hostname)) {
    throw new ByokSetupError('Blocked private or link-local Router Base URL.');
  }
  return trimmed;
}

export function buildDeterministicAdvice(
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

function parseJsonPayload(raw: string): { rootCause?: string; recommendedFix?: string; specCode?: string } | null {
  const cleaned = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  if (!cleaned) return null;
  try {
    return JSON.parse(cleaned) as { rootCause?: string; recommendedFix?: string; specCode?: string };
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(cleaned.slice(start, end + 1)) as {
          rootCause?: string;
          recommendedFix?: string;
          specCode?: string;
        };
      } catch {
        return null;
      }
    }
    return null;
  }
}

function resolveModel(config: ByokConfig): string {
  const m = config.model.trim();
  if (!m || m === 'deterministic-sandbox-v1') return DEFAULT_MODELS[config.provider];
  return m;
}

export async function requestRemediationAdvice(
  summary: CausalSummary,
  config: ByokConfig,
  options?: { gateFeedback?: string[]; includeSpec?: boolean }
): Promise<RemediationAdvice> {
  if (config.provider === 'sandbox_fallback') {
    return buildDeterministicAdvice(summary);
  }

  // WWAW MVP 0.3 RFC 2119 MUST: When the selected router requires a key, a missing key MUST stop
  // the model call with a clear setup error rather than silently pretending to run.
  const apiKey = config.apiKey.trim();
  if (!apiKey) {
    throw new ByokSetupError(
      `API key required for "${config.provider}". Enter your BYOK key in settings, or switch back to "Deterministic Sandbox (Free, No Key)" mode.`
    );
  }

  // Only masked CausalSummary (never raw_trace from sly_data) is ever sent to an external BYOK endpoint.
  const promptLines = [
    'You are a concise frontend QA & Playwright specialist.',
    options?.includeSpec
      ? 'Return strict JSON only: {"rootCause":"...","recommendedFix":"...","specCode":"import { test, expect } from \'@playwright/test\'; ..."}'
      : 'Return strict JSON only: {"rootCause":"...","recommendedFix":"..."}',
    'Rules: Never include raw credentials/secrets. If duplicate network requests exist, include page.route() with observedCalls and expect(observedCalls).toBe(1).',
    `Masked causal summary: ${JSON.stringify(summary)}`,
  ];
  if (options?.gateFeedback && options.gateFeedback.length > 0) {
    promptLines.push(
      `Previous candidate spec was REJECTED by deterministic conformance_gatekeeper for: ${options.gateFeedback.join(' ')} Fix every issue in your updated specCode.`
    );
  }
  const prompt = promptLines.join('\n');
  const model = resolveModel(config);

  if (config.provider === 'openai' || config.provider === 'mozilla_otari') {
    const base =
      config.provider === 'mozilla_otari'
        ? validateRouterBaseUrl(config.baseUrl || 'https://api.otari.ai/api/v1')
        : validateRouterBaseUrl(config.baseUrl || 'https://api.openai.com/v1');
    const endpoint = `${base}/chat/completions`;

    // Omit response_format for Otari/compatible routers so open-weight models never reject it
    const bodyPayload: Record<string, unknown> = {
      model,
      temperature: 0.1,
      messages: [{ role: 'user', content: prompt }],
    };
    if (config.provider === 'openai') {
      bodyPayload.response_format = { type: 'json_object' };
    }

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(bodyPayload),
    });

    if (!res.ok) {
      throw new ByokSetupError(
        `BYOK provider "${config.provider}" (${endpoint}) returned HTTP ${res.status}. Verify your API key, model ID ("${model}"), and router base URL.`
      );
    }

    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const parsed = parseJsonPayload(data.choices?.[0]?.message?.content ?? '');
    if (!parsed?.rootCause || !parsed?.recommendedFix) {
      throw new ByokSetupError(
        `BYOK provider "${config.provider}" returned non-JSON or incomplete response for model "${model}".`
      );
    }
    return {
      providerUsed: config.provider,
      modelUsed: model,
      rootCause: parsed.rootCause,
      recommendedFix: parsed.recommendedFix,
      specCode: typeof parsed.specCode === 'string' && parsed.specCode.trim() ? parsed.specCode : undefined,
    };
  }

  if (config.provider === 'anthropic') {
    const base = validateRouterBaseUrl(config.baseUrl || 'https://api.anthropic.com/v1');
    const res = await fetch(`${base}/messages`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: JSON.stringify({
        model,
        max_tokens: 900,
        temperature: 0.1,
        messages: [{ role: 'user', content: prompt }],
      }),
    });
    if (!res.ok) {
      throw new ByokSetupError(`Anthropic API returned HTTP ${res.status}. Check your API key and model "${model}".`);
    }
    const data = (await res.json()) as { content?: Array<{ text?: string }> };
    const parsed = parseJsonPayload(data.content?.[0]?.text ?? '');
    if (!parsed?.rootCause || !parsed?.recommendedFix) {
      throw new ByokSetupError(`Anthropic returned a non-JSON response for model "${model}".`);
    }
    return {
      providerUsed: 'anthropic',
      modelUsed: model,
      rootCause: parsed.rootCause,
      recommendedFix: parsed.recommendedFix,
      specCode: typeof parsed.specCode === 'string' && parsed.specCode.trim() ? parsed.specCode : undefined,
    };
  }

  if (config.provider === 'gemini') {
    // WWAW MVP 0.3 RFC 2119 MUST NOT: Never put API keys in URLs! Use x-goog-api-key header.
    const base = validateRouterBaseUrl(
      config.baseUrl || 'https://generativelanguage.googleapis.com/v1beta'
    );
    const endpoint = `${base}/models/${encodeURIComponent(model)}:generateContent`;
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.1, responseMimeType: 'application/json' },
      }),
    });
    if (!res.ok) {
      throw new ByokSetupError(`Gemini API returned HTTP ${res.status}. Check your API key and model "${model}".`);
    }
    const data = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const parsed = parseJsonPayload(data.candidates?.[0]?.content?.parts?.[0]?.text ?? '');
    if (!parsed?.rootCause || !parsed?.recommendedFix) {
      throw new ByokSetupError(`Gemini returned a non-JSON response for model "${model}".`);
    }
    return {
      providerUsed: 'gemini',
      modelUsed: model,
      rootCause: parsed.rootCause,
      recommendedFix: parsed.recommendedFix,
      specCode: typeof parsed.specCode === 'string' && parsed.specCode.trim() ? parsed.specCode : undefined,
    };
  }

  throw new ByokSetupError(`Unsupported LLM provider: ${String(config.provider)}`);
}
