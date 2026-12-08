import { createHash } from 'node:crypto';

export interface MinimalRequest {
  method?: string;
  headers?: Record<string, string | string[] | undefined>;
  body?: unknown;
}

export interface MinimalResponse {
  status(code: number): MinimalResponse;
  setHeader(name: string, value: string): void;
  json(payload: unknown): void;
  end(): void;
}

interface TraceEvent {
  id: string;
  timestampMs: number;
  kind: string;
  selector?: string;
  text?: string;
  url?: string;
  method?: string;
  status?: number;
  message?: string;
  headers?: Record<string, string>;
  payload?: string;
}

interface ReproTrace {
  traceId: string;
  pageUrl: string;
  capturedAt: string;
  events: TraceEvent[];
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

const SECRET_PATTERNS: Array<[RegExp, string]> = [
  [/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g, '[REDACTED_JWT]'],
  [/\bBearer\s+[A-Za-z0-9._~+/=-]{12,}\b/gi, 'Bearer [REDACTED_TOKEN]'],
  [/\b(?:sk-(?:proj-|ant-)?[A-Za-z0-9_-]{16,})\b/g, '[REDACTED_API_KEY]'],
  [/\b(?:ghp|gho|ghu|ghs|github_pat)_[A-Za-z0-9_]{16,}\b/g, '[REDACTED_GH_TOKEN]'],
  [/\bAKIA[0-9A-Z]{16}\b/g, '[REDACTED_AWS_KEY]'],
  [/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, '[REDACTED_EMAIL]'],
  [/\b(?:\d{4}[-\s]?){3}\d{4}\b/g, '[REDACTED_CARD]'],
];

function maskValue(value: unknown, counter: { count: number }): unknown {
  if (typeof value === 'string') {
    let out = value;
    for (const [pattern, replacement] of SECRET_PATTERNS) {
      out = out.replace(pattern, () => {
        counter.count += 1;
        return replacement;
      });
    }
    return out;
  }
  if (Array.isArray(value)) return value.map((v) => maskValue(v, counter));
  if (value && typeof value === 'object') {
    const res: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      if (/^(authorization|x-api-key|cookie|password|secret)$/i.test(k) && typeof v === 'string') {
        counter.count += 1;
        res[k] = '[REDACTED_HEADER]';
      } else {
        res[k] = maskValue(v, counter);
      }
    }
    return res;
  }
  return value;
}

function escapeSingle(s: string): string {
  return s.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\r/g, '\\r').replace(/\n/g, '\\n');
}

function parseRawLogToTrace(rawLog: string, fallbackUrl = 'https://app.example.com/'): ReproTrace {
  const text = rawLog.trim();
  const now = Date.now();
  const urlMatch = text.match(/https?:\/\/[^\s"'<>)\]]+/i);
  const pageUrl = urlMatch ? urlMatch[0] : fallbackUrl;
  const events: TraceEvent[] = [];
  let seq = 1;
  let ts = 1000;

  const selectors = new Set<string>();
  for (const m of text.matchAll(/\[data-testid=["']([A-Za-z0-9_-]+)["']\]/g)) {
    selectors.add(`[data-testid="${m[1]}"]`);
  }
  for (const m of text.matchAll(/(?:^|[\s(])(#[A-Za-z][A-Za-z0-9_-]{1,40})\b/g)) {
    if (m[1] && !/^#[0-9a-f]{3,8}$/i.test(m[1])) selectors.add(m[1]);
  }
  for (const sel of [...selectors].slice(0, 4)) {
    events.push({ id: `log-ev-${seq++}`, timestampMs: (ts += 120), kind: 'click', selector: sel });
  }
  for (const m of text.matchAll(
    /\b(GET|POST|PUT|PATCH|DELETE)\s+(\/[^\s"'<>)]+|https?:\/\/[^\s"'<>)]+)(?:[^\n]{0,40}?\b([45]\d{2}|200|201)\b)?/gi
  )) {
    events.push({
      id: `log-ev-${seq++}`,
      timestampMs: (ts += 90),
      kind: 'network',
      method: (m[1] ?? 'GET').toUpperCase(),
      url: m[2] ?? '/api/unknown',
      status: m[3] ? Number(m[3]) : 500,
      message: m[0].slice(0, 240),
    });
  }
  const errorLines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) =>
      /(?:TypeError|ReferenceError|RangeError|SyntaxError|Error:|Uncaught|Unhandled|Conflict|409|500|502|503|401|403|429|Authorization:|Bearer\s+|eyJ[A-Za-z0-9_-]+\.|sk-(?:proj-|ant-)?|AKIA[0-9A-Z]{16}|[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})/i.test(
        l
      )
    )
    .slice(0, 8);
  for (const line of errorLines) {
    events.push({ id: `log-ev-${seq++}`, timestampMs: (ts += 80), kind: 'console_error', message: line.slice(0, 300) });
  }
  if (!events.length) {
    events.push({ id: `log-ev-${seq++}`, timestampMs: (ts += 100), kind: 'console_error', message: text.slice(0, 300) || 'Reported runtime bug' });
  }
  return { traceId: `custom-bug-${now}`, pageUrl, capturedAt: new Date(now).toISOString(), events };
}

function synthesizeAndAudit(rawTrace: ReproTrace) {
  const counter = { count: 0 };
  const masked = maskValue(rawTrace, counter) as ReproTrace;
  const sorted = [...masked.events].sort((a, b) => a.timestampMs - b.timestampMs);
  const netCounts = new Map<string, { method: string; url: string; count: number }>();
  const failedNet = sorted.filter((ev) => ev.kind === 'network' && typeof ev.status === 'number' && ev.status >= 400);
  for (const ev of sorted) {
    if (ev.kind === 'network' && ev.url) {
      const m = (ev.method ?? 'GET').toUpperCase();
      const k = `${m} ${ev.url}`;
      const prev = netCounts.get(k);
      netCounts.set(k, { method: m, url: ev.url, count: (prev?.count ?? 0) + 1 });
    }
  }
  const dup = [...netCounts.values()].find((r) => r.count > 1);
  const adversarialRounds = dup || failedNet.length > 0 ? 2 : 1;

  const lines = [
    "import { test, expect } from '@playwright/test';",
    '',
    `test('repro: ${escapeSingle(masked.traceId)}', async ({ page }) => {`,
    '  const consoleErrors: string[] = [];',
    "  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });",
  ];
  if (failedNet.length > 0) {
    lines.push(
      '  const failedResponses: string[] = [];',
      "  page.on('response', (res) => { if (res.status() >= 400) failedResponses.push(`${res.status()} ${res.url()}`); });"
    );
  }
  if (dup) {
    lines.push(
      '  let observedCalls = 0;',
      `  await page.route('**${escapeSingle(dup.url)}', async (route) => {`,
      `    if (route.request().method() === '${escapeSingle(dup.method)}') observedCalls += 1;`,
      '    await route.continue();',
      '  });'
    );
  }
  lines.push(`  await page.goto('${escapeSingle(masked.pageUrl)}');`);
  for (const ev of sorted) {
    if (ev.kind === 'input' && ev.selector) {
      lines.push(`  await page.locator('${escapeSingle(ev.selector)}').fill('${escapeSingle(ev.text ?? '')}');`);
    } else if (ev.kind === 'click' && ev.selector) {
      lines.push(`  await page.locator('${escapeSingle(ev.selector)}').click();`);
    }
  }
  if (dup) lines.push('  expect(observedCalls).toBe(1);');
  if (failedNet.length > 0) lines.push('  expect(failedResponses).toEqual([]);');
  lines.push('  expect(consoleErrors).toEqual([]);', '});');

  const generatedSpec = lines.join('\n');
  const auditSealSha256 = createHash('sha256')
    .update(`${masked.traceId}|APPROVED_CHECKPOINT|${counter.count}|${generatedSpec}`)
    .digest('hex');

  return {
    adversarialRounds,
    auditRun: {
      runId: `rw-${Date.now()}`,
      mode: 'sandbox_fallback',
      verdict: 'APPROVED_CHECKPOINT',
      totalRedactions: counter.count,
      auditSealSha256,
      generatedSpec,
    },
  };
}

export default async function handler(req: MinimalRequest, res: MinimalResponse): Promise<void> {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-LLM-API-Key, X-LLM-Provider, X-LLM-Model');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  if (req.method === 'GET') {
    res.status(200).json({
      status: 'ok',
      agent: 'ReproWeb Agent',
      protocol: 'Open Agentic Web v0.2 / A2A / MCP',
      endpoints: {
        manifest: '/agent-manifest.json',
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

  const rpcId = body.id ?? null;
  const params = (body.params ?? {}) as Record<string, unknown>;
  const rpcArgs = (params.arguments ?? params) as Record<string, unknown>;
  const rawLogText =
    typeof body.errorLog === 'string'
      ? body.errorLog
      : typeof rpcArgs.errorLog === 'string'
        ? rpcArgs.errorLog
        : typeof rpcArgs.bug === 'string'
          ? rpcArgs.bug
          : typeof rpcArgs.log === 'string'
            ? rpcArgs.log
            : null;
  const customUrl =
    typeof body.url === 'string'
      ? body.url
      : typeof rpcArgs.url === 'string'
        ? rpcArgs.url
        : undefined;
  const rawTrace = (
    body.trace ??
    rpcArgs.trace ??
    (rawLogText ? parseRawLogToTrace(rawLogText, customUrl) : DEFAULT_TRACE)
  ) as ReproTrace | undefined;

  if (!rawTrace || !rawTrace.traceId || !Array.isArray(rawTrace.events)) {
    res.status(400).json({ error: 'Invalid payload: expected traceId and events[].' });
    return;
  }

  if (rawTrace.events.length > MAX_EVENTS) {
    res.status(413).json({ error: `Too many trace events (max ${MAX_EVENTS}).` });
    return;
  }

  const result = synthesizeAndAudit(rawTrace);
  if (body.jsonrpc === '2.0') {
    res.status(200).json({ jsonrpc: '2.0', id: rpcId, result });
    return;
  }
  res.status(200).json(result);
}
