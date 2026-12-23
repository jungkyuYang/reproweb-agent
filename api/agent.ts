import { computeAuditSealSha256, verifyAuditSealSha256 } from '../src/entities/repro-trace/audit-seal.js';
import { extractCausalChain } from '../src/entities/repro-trace/causal-chain.js';
import { neutralizePromptInjectionInObject } from '../src/entities/repro-trace/injection-guard.js';
import { parseRawBugLogToTrace } from '../src/entities/repro-trace/log-parser.js';
import { maskSecrets } from '../src/entities/repro-trace/masking.js';
import { generatePlaywrightSpec, validateGeneratedSpec } from '../src/entities/repro-trace/playwright-gen.js';
import { validateOpenAgenticBundle } from '../src/entities/repro-trace/spec-validator.js';
import type { ReproTrace } from '../src/entities/repro-trace/trace-schema.js';
import { SERVER_ALLOWED_LLM_HOSTS } from '../src/shared/lib/url-security.js';
import {
  ByokSetupError,
  DEFAULT_BYOK_CONFIG,
  DEFAULT_MODELS,
  requestRemediationAdvice,
  validateRouterBaseUrl,
  type ByokConfig,
  type LlmProviderId,
} from '../src/features/agent-runtime/byok-router.js';

export interface MinimalRequest {
  method?: string;
  url?: string;
  headers?: Record<string, string | string[] | undefined>;
  body?: unknown;
}

export interface MinimalResponse {
  status(code: number): MinimalResponse;
  setHeader(name: string, value: string): void;
  json(payload: unknown): void;
  end(): void;
}

const DEFAULT_TRACE: ReproTrace = {
  traceId: 'repro-checkout-race-001',
  pageUrl: 'https://demo-shop.example.com/checkout',
  capturedAt: '2026-12-04T08:15:00Z',
  events: [
    { id: 'ev-1', timestampMs: 8000, kind: 'input', selector: '#customer-email', text: 'alex.dev@example.com' },
    { id: 'ev-2', timestampMs: 8400, kind: 'click', selector: '#pay-btn' },
    { id: 'ev-3', timestampMs: 8460, kind: 'click', selector: '#pay-btn' },
    {
      id: 'ev-4',
      timestampMs: 8510,
      kind: 'network',
      method: 'POST',
      url: '/api/checkout',
      status: 200,
      headers: { Authorization: 'Bearer sk-proj-99887766554433221100aabb' },
      payload: 'card=4111-1111-1111-1111',
    },
    {
      id: 'ev-5',
      timestampMs: 8590,
      kind: 'network',
      method: 'POST',
      url: '/api/checkout',
      status: 409,
      message: 'Conflict: duplicate order submission without idempotency key',
    },
  ],
};

const MCP_TOOLS = [
  {
    name: 'diagnose_and_synthesize_repro',
    description:
      'Masks secrets locally, extracts the 2.5s causal chain, synthesizes a Playwright .spec.ts reproduction test, and verifies it with the deterministic gatekeeper.',
    inputSchema: {
      type: 'object',
      properties: {
        trace: { type: 'object', description: 'Structured ReproSnap trace JSON.' },
        errorLog: { type: 'string', description: 'Raw stack trace or network error log to auto-parse.' },
        url: { type: 'string', description: 'Optional fallback page URL when parsing raw error logs.' },
        windowMs: { type: 'number', default: 2500 },
      },
    },
  },
  {
    name: 'validate_wwaw_manifest',
    description:
      'Validates an Open Agentic Web (WWAW MVP 0.3) bundle (agent-manifest.json, .network.json graph & sly_data policy, links.json, agent-mcp.json, agent-card.json).',
    inputSchema: {
      type: 'object',
      properties: {
        manifest: { type: 'object' },
        network: { type: 'object' },
        links: { type: 'object' },
        agentCard: { type: 'object' },
        mcp: { type: 'object' },
      },
      required: ['manifest', 'network'],
    },
  },
  {
    name: 'verify_audit_seal',
    description:
      'Verifies the cryptographic SHA-256 audit seal of an exported ReproWeb AuditRun to detect tampering.',
    inputSchema: {
      type: 'object',
      properties: {
        traceId: { type: 'string' },
        verdict: { type: 'string' },
        totalRedactions: { type: 'number' },
        generatedSpec: { type: 'string' },
        auditSealSha256: { type: 'string' },
      },
      required: ['traceId', 'verdict', 'totalRedactions', 'generatedSpec', 'auditSealSha256'],
    },
  },
];

function getHeader(headers: MinimalRequest['headers'], name: string): string | undefined {
  if (!headers) return undefined;
  const target = name.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === target) {
      return Array.isArray(v) ? v[0] : v;
    }
  }
  return undefined;
}

function buildByokFromHeaders(headers: MinimalRequest['headers']): ByokConfig {
  const rawProviderHeader = getHeader(headers, 'x-llm-provider')?.trim().toLowerCase();
  const apiKey = getHeader(headers, 'x-llm-api-key')?.trim() ?? '';
  const baseUrlHeader = getHeader(headers, 'x-llm-base-url')?.trim();

  if (!rawProviderHeader && !apiKey) return DEFAULT_BYOK_CONFIG;

  const rawProvider = rawProviderHeader ?? 'mozilla_otari';
  if (rawProvider === 'sandbox_fallback') return DEFAULT_BYOK_CONFIG;

  const validProviders: LlmProviderId[] = ['mozilla_otari', 'openai', 'anthropic', 'gemini'];
  if (!validProviders.includes(rawProvider as LlmProviderId)) {
    throw new ByokSetupError(`Unsupported X-LLM-Provider "${rawProvider}". Use mozilla_otari, openai, anthropic, gemini, or sandbox_fallback.`);
  }
  const provider = rawProvider as LlmProviderId;

  if (!apiKey) {
    throw new ByokSetupError(`Missing X-LLM-API-Key header for BYOK provider "${provider}".`);
  }

  let validatedBaseUrl: string | undefined;
  if (baseUrlHeader) {
    validatedBaseUrl = validateRouterBaseUrl(baseUrlHeader, {
      allowLocalDev: false,
      allowedHosts: SERVER_ALLOWED_LLM_HOSTS,
    });
  }

  const model = getHeader(headers, 'x-llm-model')?.trim() || DEFAULT_MODELS[provider];

  return { provider, model, apiKey, baseUrl: validatedBaseUrl };
}

function isValidReproTrace(candidate: unknown): candidate is ReproTrace {
  if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) return false;
  const obj = candidate as Record<string, unknown>;
  if (typeof obj.traceId !== 'string' || !obj.traceId.trim()) return false;
  if (!Array.isArray(obj.events)) return false;
  return obj.events.every(
    (ev) => ev !== null && typeof ev === 'object' && !Array.isArray(ev) && typeof (ev as Record<string, unknown>).kind === 'string'
  );
}

async function runCoreDiagnosis(
  rawTrace: ReproTrace,
  windowMs: number,
  byok: ByokConfig
) {
  const { masked, totalRedactions, findings } = maskSecrets(rawTrace);
  const injectionClean = neutralizePromptInjectionInObject(masked);
  const causalSummary = extractCausalChain(injectionClean.sanitized, windowMs);
  const hasDuplicateRace = causalSummary.duplicateRequests.length > 0;

  const isByok = byok.provider !== 'sandbox_fallback';
  const serverUrlPolicy = { allowLocalDev: false, allowedHosts: SERVER_ALLOWED_LLM_HOSTS };
  let advice = await requestRemediationAdvice(causalSummary, byok, {
    includeSpec: isByok,
    urlValidation: serverUrlPolicy,
  });
  let generatedSpec = advice.specCode ?? generatePlaywrightSpec(causalSummary);
  let gateReport = validateGeneratedSpec(generatedSpec, {
    requireNetworkRaceGuard: hasDuplicateRace,
  });
  let adversarialRounds = 1;

  if (!gateReport.pass && isByok) {
    adversarialRounds = 2;
    advice = await requestRemediationAdvice(causalSummary, byok, {
      includeSpec: true,
      gateFeedback: gateReport.reasons,
      urlValidation: serverUrlPolicy,
    });
    generatedSpec = advice.specCode ?? generatePlaywrightSpec(causalSummary);
    gateReport = validateGeneratedSpec(generatedSpec, {
      requireNetworkRaceGuard: hasDuplicateRace,
    });
  }

  const verdict = gateReport.pass ? 'APPROVED_CHECKPOINT' : 'REJECTED_GATE';
  const auditSealSha256 = gateReport.pass
    ? await computeAuditSealSha256({
        traceId: causalSummary.traceId,
        verdict,
        totalRedactions,
        generatedSpec,
      })
    : undefined;

  return {
    adversarialRounds,
    advice,
    gateReport,
    causalSummary,
    auditRun: {
      runId: `rw-${Date.now()}`,
      mode: advice.providerUsed === 'sandbox_fallback' ? 'sandbox_fallback' : 'byok',
      verdict,
      totalRedactions,
      promptInjectionsNeutralized: injectionClean.count,
      unmaskedSecretCount: gateReport.unmaskedSecretCount,
      redactionRulesTriggered: findings.length,
      auditSealSha256,
      generatedSpec,
    },
  };
}

export default async function handler(req: MinimalRequest, res: MinimalResponse): Promise<void> {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'Content-Type, X-LLM-API-Key, X-LLM-Provider, X-LLM-Model, X-LLM-Base-Url'
  );
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  // Interactive demo endpoint for real browser fetch race capture (no secrets persisted)
  let reqSearchParams: URLSearchParams | null = null;
  try {
    reqSearchParams = new URL(req.url || '/api/agent', 'https://reproweb.local').searchParams;
  } catch {
    reqSearchParams = null;
  }
  if (reqSearchParams?.get('demo') === 'checkout') {
    if (req.method !== 'GET' && req.method !== 'POST') {
      res.status(405).json({ error: 'Method not allowed. Use GET or POST.' });
      return;
    }
    const rawAttempt = Number(reqSearchParams.get('attempt') ?? '1');
    const attempt = Number.isFinite(rawAttempt) && rawAttempt >= 1 ? Math.floor(rawAttempt) : 1;
    if (attempt >= 2) {
      res.status(409).json({
        error: 'Conflict: duplicate checkout submission detected without Idempotency-Key',
        attempt,
      });
      return;
    }
    res.status(200).json({ ok: true, orderId: `demo-order-${Date.now()}`, attempt });
    return;
  }

  if (req.method === 'GET') {
    res.status(200).json({
      status: 'ok',
      agent: 'ReproWeb Agent',
      protocol: 'WWAW MVP 0.3 / MCP 2025-03-26 Streamable HTTP / A2A',
      endpoints: {
        manifest: '/agent-manifest.json',
        links: '/links.json',
        agentCard: '/.well-known/agent-card.json',
        network: '/reproweb.network.json',
        mcp: '/agent-mcp.json',
      },
    });
    return;
  }

  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed. Use GET or POST.' });
    return;
  }

  const MAX_BODY_BYTES = 100_000;
  const MAX_EVENTS = 200;

  let body: Record<string, unknown>;
  try {
    let parsedBody: unknown;
    if (typeof req.body === 'string') {
      if (Buffer.byteLength(req.body, 'utf8') > MAX_BODY_BYTES) {
        res.status(413).json({ error: 'Payload too large (max 100KB).' });
        return;
      }
      parsedBody = JSON.parse(req.body);
    } else {
      const serialized = JSON.stringify(req.body ?? {});
      if (Buffer.byteLength(serialized, 'utf8') > MAX_BODY_BYTES) {
        res.status(413).json({ error: 'Payload too large (max 100KB).' });
        return;
      }
      parsedBody = req.body ?? {};
    }
    if (!parsedBody || typeof parsedBody !== 'object' || Array.isArray(parsedBody)) {
      res.status(400).json({ error: 'JSON body must be an object.' });
      return;
    }
    body = parsedBody as Record<string, unknown>;
  } catch {
    res.status(400).json({ error: 'Malformed JSON body.' });
    return;
  }

  let byok: ByokConfig;
  try {
    byok = buildByokFromHeaders(req.headers);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Invalid BYOK header configuration.';
    if (body.jsonrpc === '2.0') {
      res.status(200).json({
        jsonrpc: '2.0',
        id: body.id ?? null,
        error: { code: -32602, message },
      });
      return;
    }
    res.status(400).json({ error: message });
    return;
  }

  // Real MCP 2025-03-26 Streamable HTTP JSON-RPC 2.0 routing
  if (body.jsonrpc === '2.0' && typeof body.method === 'string') {
    const rpcId = body.id ?? null;
    const method = body.method;

    if (method.startsWith('notifications/')) {
      res.status(202).end();
      return;
    }

    if (method === 'ping') {
      res.status(200).json({ jsonrpc: '2.0', id: rpcId, result: {} });
      return;
    }

    if (method === 'initialize') {
      res.status(200).json({
        jsonrpc: '2.0',
        id: rpcId,
        result: {
          protocolVersion: '2025-03-26',
          capabilities: { tools: {} },
          serverInfo: { name: 'reproweb-agent-mcp', version: '0.2.0' },
        },
      });
      return;
    }

    if (method === 'tools/list') {
      res.status(200).json({
        jsonrpc: '2.0',
        id: rpcId,
        result: { tools: MCP_TOOLS },
      });
      return;
    }

    if (method === 'tools/call') {
      const params = (body.params ?? {}) as Record<string, unknown>;
      const toolName = typeof params.name === 'string' ? params.name : '';
      const args = (params.arguments ?? {}) as Record<string, unknown>;

      if (toolName === 'verify_audit_seal') {
        if (
          typeof args.traceId !== 'string' ||
          typeof args.verdict !== 'string' ||
          typeof args.totalRedactions !== 'number' ||
          typeof args.generatedSpec !== 'string' ||
          typeof args.auditSealSha256 !== 'string'
        ) {
          res.status(200).json({
            jsonrpc: '2.0',
            id: rpcId,
            error: {
              code: -32602,
              message: 'verify_audit_seal requires traceId, verdict, totalRedactions, generatedSpec, and auditSealSha256.',
            },
          });
          return;
        }
        const check = await verifyAuditSealSha256({
          traceId: args.traceId,
          verdict: args.verdict,
          totalRedactions: args.totalRedactions,
          generatedSpec: args.generatedSpec,
          auditSealSha256: args.auditSealSha256,
        });
        res.status(200).json({
          jsonrpc: '2.0',
          id: rpcId,
          result: {
            content: [{ type: 'text', text: JSON.stringify(check, null, 2) }],
            structuredContent: check,
            isError: !check.valid,
          },
        });
        return;
      }

      if (toolName === 'validate_wwaw_manifest') {
        if (!args.manifest || !args.network || typeof args.manifest !== 'object' || typeof args.network !== 'object') {
          res.status(200).json({
            jsonrpc: '2.0',
            id: rpcId,
            error: { code: -32602, message: 'validate_wwaw_manifest requires manifest and network objects.' },
          });
          return;
        }
        const report = validateOpenAgenticBundle({
          manifest: args.manifest as Record<string, unknown>,
          network: args.network as Record<string, unknown>,
          links: (args.links as Record<string, unknown> | undefined) ?? undefined,
          agentCard: (args.agentCard as Record<string, unknown> | undefined) ?? undefined,
          mcp: (args.mcp as Record<string, unknown> | undefined) ?? undefined,
        });
        res.status(200).json({
          jsonrpc: '2.0',
          id: rpcId,
          result: {
            content: [{ type: 'text', text: JSON.stringify(report, null, 2) }],
            structuredContent: report,
            isError: !report.pass,
          },
        });
        return;
      }

      if (toolName === 'diagnose_and_synthesize_repro') {
        const rawLogText =
          typeof args.errorLog === 'string' && args.errorLog.trim()
            ? args.errorLog
            : typeof args.bug === 'string' && args.bug.trim()
              ? args.bug
              : typeof args.log === 'string' && args.log.trim()
                ? args.log
                : null;
        const customUrl = typeof args.url === 'string' ? args.url : undefined;
        const windowMs =
          typeof args.windowMs === 'number' && Number.isFinite(args.windowMs) && args.windowMs > 0
            ? Math.max(100, Math.min(60_000, Math.round(args.windowMs)))
            : 2500;
        const rawTrace =
          args.trace !== undefined
            ? args.trace
            : rawLogText
              ? parseRawBugLogToTrace(rawLogText, customUrl)
              : args.useSample === true
                ? DEFAULT_TRACE
                : undefined;

        if (!isValidReproTrace(rawTrace)) {
          res.status(200).json({
            jsonrpc: '2.0',
            id: rpcId,
            error: {
              code: -32602,
              message: 'Invalid trace payload: provide a valid trace {traceId, events[]} or non-empty errorLog (or set useSample: true).',
            },
          });
          return;
        }
        if (rawTrace.events.length > MAX_EVENTS) {
          res.status(200).json({
            jsonrpc: '2.0',
            id: rpcId,
            error: { code: -32602, message: `Too many trace events (max ${MAX_EVENTS}).` },
          });
          return;
        }

        try {
          const result = await runCoreDiagnosis(rawTrace, windowMs, byok);
          res.status(200).json({
            jsonrpc: '2.0',
            id: rpcId,
            result: {
              content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
              structuredContent: result,
              isError: result.auditRun.verdict !== 'APPROVED_CHECKPOINT',
            },
          });
        } catch (err) {
          res.status(200).json({
            jsonrpc: '2.0',
            id: rpcId,
            error: { code: -32000, message: err instanceof Error ? err.message : 'Tool execution error.' },
          });
        }
        return;
      }

      res.status(200).json({
        jsonrpc: '2.0',
        id: rpcId,
        error: { code: -32601, message: `Unknown MCP tool "${toolName}".` },
      });
      return;
    }

    if (method === 'message/send' || method === 'tasks/send') {
      const params = (body.params ?? {}) as Record<string, unknown>;
      const taskId =
        typeof params.id === 'string' && params.id.trim()
          ? params.id.trim().slice(0, 80)
          : `a2a_${Date.now().toString(36)}`;
      const msg = (params.message ?? {}) as Record<string, unknown>;
      const parts = Array.isArray(msg.parts) ? (msg.parts as Record<string, unknown>[]) : [];
      let rawTrace: ReproTrace | undefined;
      const textChunks: string[] = [];
      let customUrl: string | undefined;

      for (const part of parts) {
        if (!part || typeof part !== 'object') continue;
        if (part.type === 'data' && part.data && typeof part.data === 'object') {
          const d = part.data as Record<string, unknown>;
          if (d.trace && isValidReproTrace(d.trace)) rawTrace = d.trace;
          else if (isValidReproTrace(d)) rawTrace = d;
          if (typeof d.url === 'string') customUrl = d.url;
        } else if (part.type === 'text' && typeof part.text === 'string' && part.text.trim()) {
          textChunks.push(part.text.trim());
        }
      }

      if (!rawTrace && textChunks.length > 0) {
        rawTrace = parseRawBugLogToTrace(textChunks.join('\n'), customUrl);
      }
      if (!isValidReproTrace(rawTrace)) {
        res.status(200).json({
          jsonrpc: '2.0',
          id: rpcId,
          error: {
            code: -32602,
            message: 'A2A message/send requires message.parts with a valid ReproTrace data part or non-empty bug log text.',
          },
        });
        return;
      }
      if (rawTrace.events.length > MAX_EVENTS) {
        res.status(200).json({
          jsonrpc: '2.0',
          id: rpcId,
          error: { code: -32602, message: `Too many trace events (max ${MAX_EVENTS}).` },
        });
        return;
      }

      try {
        const result = await runCoreDiagnosis(rawTrace, 2500, byok);
        res.status(200).json({
          jsonrpc: '2.0',
          id: rpcId,
          result: {
            id: taskId,
            status: {
              state: result.auditRun.verdict === 'APPROVED_CHECKPOINT' ? 'completed' : 'failed',
              timestamp: new Date().toISOString(),
            },
            artifacts: [
              {
                name: 'playwright-repro-spec',
                parts: [
                  { type: 'text', text: result.auditRun.generatedSpec ?? '' },
                  { type: 'data', data: result },
                ],
              },
            ],
          },
        });
      } catch (err) {
        res.status(200).json({
          jsonrpc: '2.0',
          id: rpcId,
          error: { code: -32000, message: err instanceof Error ? err.message : 'A2A task execution failed.' },
        });
      }
      return;
    }

    res.status(200).json({
      jsonrpc: '2.0',
      id: rpcId,
      error: { code: -32601, message: `Unsupported JSON-RPC method "${method}".` },
    });
    return;
  }

  // Direct REST JSON endpoint (backwards-compatible)
  const rawLogText = typeof body.errorLog === 'string' ? body.errorLog : null;
  const customUrl = typeof body.url === 'string' ? body.url : undefined;
  const windowMs =
    typeof body.windowMs === 'number' && Number.isFinite(body.windowMs) && body.windowMs > 0
      ? Math.max(100, Math.min(60_000, Math.round(body.windowMs)))
      : 2500;
  const rawTrace = (
    body.trace ?? (rawLogText ? parseRawBugLogToTrace(rawLogText, customUrl) : DEFAULT_TRACE)
  ) as ReproTrace | undefined;

  if (!isValidReproTrace(rawTrace)) {
    res.status(400).json({ error: 'Invalid payload: expected traceId and valid events[].' });
    return;
  }
  if (rawTrace.events.length > MAX_EVENTS) {
    res.status(413).json({ error: `Too many trace events (max ${MAX_EVENTS}).` });
    return;
  }

  try {
    const result = await runCoreDiagnosis(rawTrace, windowMs, byok);
    res.status(200).json(result);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Diagnosis failed.' });
  }
}
