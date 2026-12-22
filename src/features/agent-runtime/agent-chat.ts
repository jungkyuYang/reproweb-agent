import { verifyAuditSealSha256 } from '../../entities/repro-trace/audit-seal.js';
import { parseRawBugLogToTrace } from '../../entities/repro-trace/log-parser.js';
import type { ReproTrace } from '../../entities/repro-trace/trace-schema.js';
import { SAMPLE_TRACE_FIXTURES } from '../../entities/repro-trace/sample-traces.js';
import { runReproAgentNetwork, type AgentRunResult } from './agent-runner.js';
import {
  ByokSetupError,
  DEFAULT_BASE_URLS,
  DEFAULT_BYOK_CONFIG,
  DEFAULT_MODELS,
  validateRouterBaseUrl,
  type ByokConfig,
  type LlmProviderId,
} from './byok-router.js';
import bundledNetworkJson from '../../../public/reproweb.network.json';

export interface AgentChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'tool';
  content: string;
  toolName?: string;
  timestamp: string;
}

export interface AgentChatToolCallRecord {
  name: string;
  arguments: Record<string, unknown>;
  result: Record<string, unknown>;
}

export interface AgentChatTurnResult {
  reply: string;
  toolCalls: AgentChatToolCallRecord[];
  latestRun?: AgentRunResult;
  modelUsed: string;
  providerUsed: LlmProviderId;
}

const GROUNDED_TOOL_SCHEMAS = [
  {
    name: 'website_diagnose_browser_trace',
    description:
      'Run the local ReproWeb diagnostic pipeline on a browser bug log or sample scenario: masks secrets in browser-local sly_data, extracts the 2.5s causal failure chain, synthesizes a Gatekeeper-verified Playwright .spec.ts test, and issues a SHA-256 audit seal.',
    parameters: {
      type: 'object',
      properties: {
        bug_log: {
          type: 'string',
          description: 'Optional raw browser error log, stack trace, or HTTP failure text to diagnose.',
        },
        scenario: {
          type: 'string',
          enum: ['checkout_race', 'auth_401', 'csp_crash'],
          description: 'Optional built-in sample failure trace to diagnose when no bug_log is given.',
        },
      },
      required: [],
    },
  },
  {
    name: 'website_verify_audit_seal',
    description:
      'Cryptographically verify the SHA-256 audit seal of the latest ReproWeb diagnostic run to detect tampering.',
    parameters: {
      type: 'object',
      properties: {
        trace_id: {
          type: 'string',
          description: 'Optional traceId to verify (defaults to the most recent run in the workbench).',
        },
      },
      required: [],
    },
  },
] as const;

export function detectByokPatchFromKey(rawKey: string, current: ByokConfig): Partial<ByokConfig> {
  const key = rawKey.trim();
  if (!key) {
    return { apiKey: '' };
  }
  if (key.startsWith('otk_v1_eu_')) {
    return {
      provider: 'mozilla_otari',
      apiKey: key,
      baseUrl: 'https://eu.api.otari.ai/api/v1',
      model:
        current.provider === 'mozilla_otari' && current.model && current.model !== 'deterministic-sandbox-v1'
          ? current.model
          : DEFAULT_MODELS.mozilla_otari,
    };
  }
  if (key.startsWith('otk_') || key.startsWith('otari_')) {
    return {
      provider: 'mozilla_otari',
      apiKey: key,
      baseUrl:
        current.provider === 'mozilla_otari' && current.baseUrl && !current.baseUrl.includes('eu.api.otari.ai')
          ? current.baseUrl
          : DEFAULT_BASE_URLS.mozilla_otari,
      model: current.provider === 'mozilla_otari' && current.model && current.model !== 'deterministic-sandbox-v1'
        ? current.model
        : DEFAULT_MODELS.mozilla_otari,
    };
  }
  if (key.startsWith('sk-ant-')) {
    return {
      provider: 'anthropic',
      apiKey: key,
      baseUrl: DEFAULT_BASE_URLS.anthropic,
      model: DEFAULT_MODELS.anthropic,
    };
  }
  if (key.startsWith('sk-or-')) {
    return {
      provider: 'mozilla_otari',
      apiKey: key,
      baseUrl: 'https://openrouter.ai/api/v1',
      model: 'openai/gpt-4o-mini',
    };
  }
  if (key.startsWith('AIza')) {
    return {
      provider: 'gemini',
      apiKey: key,
      baseUrl: DEFAULT_BASE_URLS.gemini,
      model: DEFAULT_MODELS.gemini,
    };
  }
  if (key.startsWith('gsk_')) {
    return {
      provider: 'openai',
      apiKey: key,
      baseUrl: 'https://api.groq.com/openai/v1',
      model: 'llama-3.3-70b-versatile',
    };
  }
  if (key.startsWith('hf_')) {
    return {
      provider: 'openai',
      apiKey: key,
      baseUrl: 'https://router.huggingface.co/v1',
      model: 'Qwen/Qwen2.5-72B-Instruct',
    };
  }
  if (key.startsWith('sk-')) {
    return {
      provider: 'openai',
      apiKey: key,
      baseUrl: DEFAULT_BASE_URLS.openai,
      model: DEFAULT_MODELS.openai,
    };
  }
  const targetProvider: LlmProviderId =
    current.provider === 'sandbox_fallback' ? 'mozilla_otari' : current.provider;
  return {
    provider: targetProvider,
    apiKey: key,
    baseUrl:
      current.provider === targetProvider && current.baseUrl
        ? current.baseUrl
        : DEFAULT_BASE_URLS[targetProvider],
    model:
      current.provider === targetProvider && current.model && current.model !== 'deterministic-sandbox-v1'
        ? current.model
        : DEFAULT_MODELS[targetProvider],
  };
}

async function loadFrontManInstructions(
  manifestUrl?: URL,
  fetchImpl: typeof fetch = fetch
): Promise<string> {
  try {
    if (manifestUrl) {
      const mRes = await fetchImpl(manifestUrl, { credentials: 'omit' });
      if (mRes.ok) {
        const manifest = (await mRes.json()) as { networks?: Array<{ hocon?: string; front_man?: string }> };
        const net = manifest.networks?.[0];
        if (net?.hocon) {
          const nRes = await fetchImpl(new URL(net.hocon, manifestUrl), { credentials: 'omit' });
          if (nRes.ok) {
            const network = (await nRes.json()) as {
              tools?: Array<{ name?: string; instructions?: string }>;
            };
            const fm = network.tools?.find((t) => t.name === (net.front_man || 'repro_front_man'));
            if (fm?.instructions?.trim()) return fm.instructions.trim();
          }
        }
      }
    }
  } catch {
    // Fall back to bundled network instructions when offline or in unit tests
  }
  const bundledFm = (bundledNetworkJson as { tools?: Array<{ name?: string; instructions?: string }> }).tools?.find(
    (t) => t.name === 'repro_front_man'
  );
  return (
    bundledFm?.instructions?.trim() ||
    'Keep raw_trace strictly inside sly_data. Invoke causal_privacy_analyzer first so zero secrets leave the browser boundary.'
  );
}

function selectTraceForTool(args: Record<string, unknown>, activeTrace?: ReproTrace): ReproTrace {
  const bugLog = typeof args.bug_log === 'string' ? args.bug_log.trim() : '';
  if (bugLog) {
    return parseRawBugLogToTrace(bugLog);
  }
  const fallback = SAMPLE_TRACE_FIXTURES[0]!.trace;
  const scenario = typeof args.scenario === 'string' ? args.scenario.trim().toLowerCase() : '';
  if (scenario === 'auth_401') {
    return SAMPLE_TRACE_FIXTURES[1]?.trace ?? fallback;
  }
  if (scenario === 'csp_crash') {
    return SAMPLE_TRACE_FIXTURES[2]?.trace ?? fallback;
  }
  if (scenario === 'checkout_race') {
    return fallback;
  }
  return activeTrace ?? fallback;
}

async function executeGroundedSiteTool(
  toolName: string,
  args: Record<string, unknown>,
  ctx: {
    activeTrace?: ReproTrace;
    latestRun?: AgentRunResult;
    manifestUrl?: URL;
    fetchImpl?: typeof fetch;
    onDiagnosisResult?: (run: AgentRunResult) => void;
  }
): Promise<{ output: Record<string, unknown>; updatedRun?: AgentRunResult }> {
  if (toolName === 'website_diagnose_browser_trace') {
    const trace = selectTraceForTool(args, ctx.activeTrace);
    const run = await runReproAgentNetwork(trace, {
      byok: DEFAULT_BYOK_CONFIG,
      manifestUrl: ctx.manifestUrl,
      fetchImpl: ctx.fetchImpl,
    });
    ctx.onDiagnosisResult?.(run);
    return {
      updatedRun: run,
      output: {
        ok: true,
        tool: toolName,
        traceId: run.causalSummary.traceId,
        verdict: run.auditRun.verdict,
        secretsRedacted: run.auditRun.totalRedactions,
        unmaskedLeaks: run.auditRun.unmaskedSecretCount,
        rootCause: run.advice.rootCause,
        recommendedFix: run.advice.recommendedFix,
        auditSealSha256: run.auditRun.auditSealSha256 ?? null,
        playwrightSpecLines: (run.auditRun.generatedSpec ?? '').split('\n').length,
      },
    };
  }

  if (toolName === 'website_verify_audit_seal') {
    let target = ctx.latestRun;
    if (!target) {
      const trace = selectTraceForTool({}, ctx.activeTrace);
      target = await runReproAgentNetwork(trace, {
        byok: DEFAULT_BYOK_CONFIG,
        manifestUrl: ctx.manifestUrl,
        fetchImpl: ctx.fetchImpl,
      });
      ctx.onDiagnosisResult?.(target);
    }
    const check = await verifyAuditSealSha256({
      traceId: target.causalSummary.traceId,
      verdict: target.auditRun.verdict,
      totalRedactions: target.auditRun.totalRedactions,
      generatedSpec: target.auditRun.generatedSpec ?? '',
      auditSealSha256: target.auditRun.auditSealSha256 ?? '',
    });
    return {
      updatedRun: target,
      output: {
        ok: check.valid,
        tool: toolName,
        traceId: target.causalSummary.traceId,
        valid: check.valid,
        auditSealSha256: check.expected,
      },
    };
  }

  return {
    output: {
      ok: false,
      error: `Unknown site action "${toolName}". Available site actions: website_diagnose_browser_trace, website_verify_audit_seal.`,
    },
  };
}

function safeParseArgs(raw: unknown): Record<string, unknown> {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    return raw as Record<string, unknown>;
  }
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      return {};
    }
  }
  return {};
}

export async function runAgentChatTurn(options: {
  userMessage: string;
  history?: AgentChatMessage[];
  byok: ByokConfig;
  activeTrace?: ReproTrace;
  latestRun?: AgentRunResult;
  manifestUrl?: URL;
  fetchImpl?: typeof fetch;
  onDiagnosisResult?: (run: AgentRunResult) => void;
}): Promise<AgentChatTurnResult> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const userMessage = options.userMessage.trim();
  if (!userMessage) {
    throw new ByokSetupError('Enter a diagnostic prompt or question for ReproWeb Agent.');
  }

  const byok = options.byok;
  let latestRun = options.latestRun;
  const toolCalls: AgentChatToolCallRecord[] = [];

  // Free Sandbox mode (no API key): run local grounded diagnostic tool directly at $0
  if (byok.provider === 'sandbox_fallback') {
    const looksLikeLog = /https?:\/\/|\b(?:POST|GET|PUT|DELETE|PATCH)\s+\/|TypeError|ReferenceError|SyntaxError|Error:|Bearer\s+\S+|sk-[A-Za-z0-9]|AIza[A-Za-z0-9_-]{10,}/i.test(
      userMessage
    );
    const scenario = /401|auth|token|refresh/i.test(userMessage)
      ? 'auth_401'
      : /csp|null|dom|crash/i.test(userMessage)
        ? 'csp_crash'
        : 'checkout_race';
    const args: Record<string, unknown> = looksLikeLog ? { bug_log: userMessage } : { scenario };
    const exec = await executeGroundedSiteTool('website_diagnose_browser_trace', args, {
      activeTrace: options.activeTrace,
      latestRun,
      manifestUrl: options.manifestUrl,
      fetchImpl,
      onDiagnosisResult: options.onDiagnosisResult,
    });
    latestRun = exec.updatedRun;
    toolCalls.push({ name: 'website_diagnose_browser_trace', arguments: args, result: exec.output });
    const out = exec.output;
    return {
      reply: `Sandbox diagnosis complete (${String(out.verdict)}): ${String(out.rootCause)} Redacted ${String(out.secretsRedacted)} secret(s) locally in sly_data, generated ${String(out.playwrightSpecLines)} lines of Playwright .spec.ts, and sealed with SHA-256 ${String(out.auditSealSha256 ?? '').slice(0, 16)}…. Enter a BYOK/Otari key above to converse with a live LLM.`,
      toolCalls,
      latestRun,
      modelUsed: 'deterministic-sandbox-v1',
      providerUsed: 'sandbox_fallback',
    };
  }

  const apiKey = byok.apiKey.trim();
  if (!apiKey) {
    throw new ByokSetupError(
      `API key required for "${byok.provider}". Enter your BYOK key above and click Save Key, or switch to Sandbox (Free).`
    );
  }

  const instructions = await loadFrontManInstructions(options.manifestUrl, fetchImpl);
  const model = byok.model.trim() && byok.model.trim() !== 'deterministic-sandbox-v1'
    ? byok.model.trim()
    : DEFAULT_MODELS[byok.provider];

  const priorTurns = (options.history ?? [])
    .filter((m) => m.role === 'user' || m.role === 'assistant')
    .slice(-6);

  // Anthropic native browser-direct tool-calling loop
  if (byok.provider === 'anthropic') {
    const base = validateRouterBaseUrl(byok.baseUrl || DEFAULT_BASE_URLS.anthropic);
    const messages: Array<{ role: 'user' | 'assistant'; content: unknown }> = [
      ...priorTurns.map((m) => ({ role: m.role as 'user' | 'assistant', content: m.content })),
      { role: 'user', content: userMessage },
    ];
    const tools = GROUNDED_TOOL_SCHEMAS.map((t) => ({
      name: t.name,
      description: t.description,
      input_schema: t.parameters,
    }));

    for (let step = 0; step < 6; step += 1) {
      const res = await fetchImpl(`${base}/messages`, {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(25_000),
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
          'anthropic-dangerous-direct-browser-access': 'true',
        },
        body: JSON.stringify({
          model,
          max_tokens: 800,
          temperature: 0.1,
          system: instructions,
          tools,
          messages,
        }),
      });
      if (!res.ok) {
        throw new ByokSetupError(`Anthropic returned HTTP ${res.status}. Verify your API key and model "${model}".`);
      }
      const data = (await res.json()) as {
        content?: Array<{ type: string; text?: string; id?: string; name?: string; input?: Record<string, unknown> }>;
      };
      const blocks = data.content ?? [];
      const toolUses = blocks.filter((b) => b.type === 'tool_use' && b.name);
      if (toolUses.length === 0) {
        const text = blocks.filter((b) => b.type === 'text' && b.text).map((b) => b.text).join('\n').trim();
        return {
          reply: text || 'Completed diagnostic turn.',
          toolCalls,
          latestRun,
          modelUsed: model,
          providerUsed: 'anthropic',
        };
      }
      messages.push({ role: 'assistant', content: blocks });
      const toolResults: Array<{ type: 'tool_result'; tool_use_id: string; content: string }> = [];
      for (const tu of toolUses) {
        const args = safeParseArgs(tu.input);
        const exec = await executeGroundedSiteTool(tu.name!, args, {
          activeTrace: options.activeTrace,
          latestRun,
          manifestUrl: options.manifestUrl,
          fetchImpl,
          onDiagnosisResult: options.onDiagnosisResult,
        });
        if (exec.updatedRun) latestRun = exec.updatedRun;
        toolCalls.push({ name: tu.name!, arguments: args, result: exec.output });
        toolResults.push({
          type: 'tool_result',
          tool_use_id: tu.id ?? `call_${step}`,
          content: JSON.stringify(exec.output),
        });
      }
      messages.push({ role: 'user', content: toolResults });
    }
    return {
      reply: 'Diagnostic tool loop completed.',
      toolCalls,
      latestRun,
      modelUsed: model,
      providerUsed: 'anthropic',
    };
  }

  // Gemini native browser-direct tool-calling loop (key strictly via x-goog-api-key header)
  if (byok.provider === 'gemini') {
    const base = validateRouterBaseUrl(byok.baseUrl || DEFAULT_BASE_URLS.gemini);
    const endpoint = `${base}/models/${encodeURIComponent(model)}:generateContent`;
    const contents: Array<{ role: string; parts: Array<Record<string, unknown>> }> = [
      ...priorTurns.map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.content }],
      })),
      { role: 'user', parts: [{ text: userMessage }] },
    ];
    const tools = [
      {
        functionDeclarations: GROUNDED_TOOL_SCHEMAS.map((t) => ({
          name: t.name,
          description: t.description,
          parameters: t.parameters,
        })),
      },
    ];

    for (let step = 0; step < 6; step += 1) {
      const res = await fetchImpl(endpoint, {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(25_000),
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: instructions }] },
          contents,
          tools,
          generationConfig: { temperature: 0.1 },
        }),
      });
      if (!res.ok) {
        throw new ByokSetupError(`Gemini returned HTTP ${res.status}. Verify your API key and model "${model}".`);
      }
      const data = (await res.json()) as {
        candidates?: Array<{
          content?: {
            parts?: Array<{
              text?: string;
              functionCall?: { name: string; args?: Record<string, unknown> };
            }>;
          };
        }>;
      };
      const parts = data.candidates?.[0]?.content?.parts ?? [];
      const calls = parts.filter((p) => p.functionCall?.name);
      if (calls.length === 0) {
        const text = parts.filter((p) => p.text).map((p) => p.text).join('\n').trim();
        return {
          reply: text || 'Completed diagnostic turn.',
          toolCalls,
          latestRun,
          modelUsed: model,
          providerUsed: 'gemini',
        };
      }
      contents.push({ role: 'model', parts: parts as Array<Record<string, unknown>> });
      const responseParts: Array<Record<string, unknown>> = [];
      for (const c of calls) {
        const fn = c.functionCall!;
        const args = safeParseArgs(fn.args);
        const exec = await executeGroundedSiteTool(fn.name, args, {
          activeTrace: options.activeTrace,
          latestRun,
          manifestUrl: options.manifestUrl,
          fetchImpl,
          onDiagnosisResult: options.onDiagnosisResult,
        });
        if (exec.updatedRun) latestRun = exec.updatedRun;
        toolCalls.push({ name: fn.name, arguments: args, result: exec.output });
        responseParts.push({
          functionResponse: {
            name: fn.name,
            response: exec.output,
          },
        });
      }
      contents.push({ role: 'user', parts: responseParts });
    }
    return {
      reply: 'Diagnostic tool loop completed.',
      toolCalls,
      latestRun,
      modelUsed: model,
      providerUsed: 'gemini',
    };
  }

  // OpenAI-compatible browser-direct tool-calling loop (Mozilla Otari US/EU, OpenAI, OpenRouter, Groq, HF)
  const base = validateRouterBaseUrl(byok.baseUrl || DEFAULT_BASE_URLS[byok.provider]);
  const endpoint = `${base}/chat/completions`;
  const messages: Array<Record<string, unknown>> = [
    { role: 'system', content: instructions },
    ...priorTurns.map((m) => ({ role: m.role, content: m.content })),
    { role: 'user', content: userMessage },
  ];
  const tools = GROUNDED_TOOL_SCHEMAS.map((t) => ({
    type: 'function',
    function: {
      name: t.name,
      description: t.description,
      parameters: t.parameters,
    },
  }));

  for (let step = 0; step < 6; step += 1) {
    const res = await fetchImpl(endpoint, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(25_000),
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0.1,
        max_tokens: 1024,
        messages,
        tools,
        tool_choice: 'auto',
      }),
    });

    if (!res.ok) {
      throw new ByokSetupError(
        `BYOK provider "${byok.provider}" returned HTTP ${res.status}. Verify your API key, model ("${model}"), and Router Base URL.`
      );
    }

    const data = (await res.json()) as {
      choices?: Array<{
        message?: {
          role?: string;
          content?: string | null;
          tool_calls?: Array<{
            id: string;
            type?: string;
            function?: { name: string; arguments?: string };
          }>;
        };
      }>;
    };

    const assistantMsg = data.choices?.[0]?.message;
    const calls = assistantMsg?.tool_calls ?? [];
    if (calls.length === 0) {
      const replyText = (assistantMsg?.content ?? '').trim();
      return {
        reply: replyText || 'Completed diagnostic turn.',
        toolCalls,
        latestRun,
        modelUsed: model,
        providerUsed: byok.provider,
      };
    }

    messages.push({
      role: 'assistant',
      content: assistantMsg?.content ?? null,
      tool_calls: calls,
    });

    for (const tc of calls) {
      const fnName = tc.function?.name ?? '';
      const args = safeParseArgs(tc.function?.arguments);
      const exec = await executeGroundedSiteTool(fnName, args, {
        activeTrace: options.activeTrace,
        latestRun,
        manifestUrl: options.manifestUrl,
        fetchImpl,
        onDiagnosisResult: options.onDiagnosisResult,
      });
      if (exec.updatedRun) latestRun = exec.updatedRun;
      toolCalls.push({ name: fnName, arguments: args, result: exec.output });
      messages.push({
        role: 'tool',
        tool_call_id: tc.id,
        name: fnName,
        content: JSON.stringify(exec.output),
      });
    }
  }

  return {
    reply: 'Diagnostic tool loop completed.',
    toolCalls,
    latestRun,
    modelUsed: model,
    providerUsed: byok.provider,
  };
}
