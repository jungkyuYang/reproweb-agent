import { computeAuditSealSha256, verifyAuditSealSha256 } from '../src/core/audit-seal.js';
import { extractCausalChain } from '../src/core/causal-chain.js';
import { parseRawBugLogToTrace } from '../src/core/log-parser.js';
import { maskSecrets } from '../src/core/masking.js';
import { generatePlaywrightSpec, validateGeneratedSpec } from '../src/core/playwright-gen.js';
import { validateOpenAgenticBundle } from '../src/core/spec-validator.js';
import type { ReproTrace } from '../src/core/trace-schema.js';
import {
  DEFAULT_BYOK_CONFIG,
  DEFAULT_MODELS,
  requestRemediationAdvice,
  type ByokConfig,
  type LlmProviderId,
} from '../src/runtime/byok-router.js';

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
  const apiKey = getHeader(headers, 'x-llm-api-key')?.trim() ?? '';
  if (!apiKey) return DEFAULT_BYOK_CONFIG;

  const rawProvider = getHeader(headers, 'x-llm-provider')?.trim().toLowerCase() ?? 'mozilla_otari';
  const validProviders: LlmProviderId[] = ['mozilla_otari', 'openai', 'anthropic', 'gemini'];
  const provider: LlmProviderId = validProviders.includes(rawProvider as LlmProviderId)
    ? (rawProvider as LlmProviderId)
    : 'mozilla_otari';

  const model = getHeader(headers, 'x-llm-model')?.trim() || DEFAULT_MODELS[provider];
  const baseUrl = getHeader(headers, 'x-llm-base-url')?.trim();

  return { provider, model, apiKey, baseUrl };
}

async function runCoreDiagnosis(
  rawTrace: ReproTrace,
  windowMs: number,
  byok: ByokConfig
) {
  const { masked, totalRedactions, findings } = maskSecrets(rawTrace);
  const causalSummary = extractCausalChain(masked, windowMs);
  const hasDuplicateRace = causalSummary.duplicateRequests.length > 0;

  const isByok = byok.provider !== 'sandbox_fallback';
  let advice = await requestRemediationAdvice(causalSummary, byok, { includeSpec: isByok });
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
  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  // Interactive demo endpoint for real browser fetch race capture (no secrets persisted)
  if (req.url && req.url.includes('demo=checkout')) {
    const attemptMatch = req.url.match(/attempt=(\d+)/);
    const attempt = attemptMatch ? Number(attemptMatch[1]) : 1;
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
    if (typeof req.body === 'string') {
      if (req.body.length > MAX_BODY_BYTES) {
        res.status(413).json({ error: 'Payload too large (max 100KB).' });
        return;
      }
      body = JSON.parse(req.body) as Record<string, unknown>;
    } else {
      const serialized = JSON.stringify(req.body ?? {});
      if (serialized.length > MAX_BODY_BYTES) {
        res.status(413).json({ error: 'Payload too large (max 100KB).' });
        return;
      }
      body = (req.body ?? {}) as Record<string, unknown>;
    }
  } catch {
    res.status(400).json({ error: 'Malformed JSON body.' });
    return;
  }

  const byok = buildByokFromHeaders(req.headers);

  // Real MCP 2025-03-26 Streamable HTTP JSON-RPC 2.0 routing
  if (body.jsonrpc === '2.0' && typeof body.method === 'string') {
    const rpcId = body.id ?? null;
    const method = body.method;

    if (method === 'notifications/initialized') {
      res.status(202).end();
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
          agentCard: (args.agentCard as Record<string, unknown> | undefined) ?? {
            name: 'External',
            skills: [{ id: 'default', name: 'default' }],
            securitySchemes: { public_sandbox: { type: 'none' } },
          },
          mcp: (args.mcp as Record<string, unknown> | undefined) ?? {
            mcpVersion: '2025-03-26',
            server: { transport: 'streamable-http' },
            tools: MCP_TOOLS,
          },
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
          typeof args.errorLog === 'string'
            ? args.errorLog
            : typeof args.bug === 'string'
              ? args.bug
              : typeof args.log === 'string'
                ? args.log
                : null;
        const customUrl = typeof args.url === 'string' ? args.url : undefined;
        const windowMs = typeof args.windowMs === 'number' && args.windowMs > 0 ? args.windowMs : 2500;
        const rawTrace = (
          args.trace ?? (rawLogText ? parseRawBugLogToTrace(rawLogText, customUrl) : DEFAULT_TRACE)
        ) as ReproTrace | undefined;

        if (!rawTrace || !rawTrace.traceId || !Array.isArray(rawTrace.events)) {
          res.status(200).json({
            jsonrpc: '2.0',
            id: rpcId,
            error: { code: -32602, message: 'Invalid trace payload: expected traceId and events[].' },
          });
          return;
        }
        if (rawTrace.events.length > MAX_EVENTS) {
          res.status(413).json({ error: `Too many trace events (max ${MAX_EVENTS}).` });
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
  const windowMs = typeof body.windowMs === 'number' && body.windowMs > 0 ? body.windowMs : 2500;
  const rawTrace = (
    body.trace ?? (rawLogText ? parseRawBugLogToTrace(rawLogText, customUrl) : DEFAULT_TRACE)
  ) as ReproTrace | undefined;

  if (!rawTrace || !rawTrace.traceId || !Array.isArray(rawTrace.events)) {
    res.status(400).json({ error: 'Invalid payload: expected traceId and events[].' });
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
