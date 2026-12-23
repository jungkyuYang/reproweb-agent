import type { ReproTrace } from './trace-schema.js';

type TraceEvent = ReproTrace['events'][number];

/**
 * Parses arbitrary raw error logs, stack traces, console outputs, or HTTP failure lines
 * into a structured ReproTrace so judges/users can paste real bugs instead of only fixtures.
 */
export function parseRawBugLogToTrace(
  rawLog: string,
  fallbackUrl = 'https://app.example.com/'
): ReproTrace {
  const text = rawLog.trim();
  const now = Date.now();
  const urlMatch = text.match(/https?:\/\/[^\s"'<>)\]]+/i);
  const pageUrl = urlMatch ? urlMatch[0] : fallbackUrl;

  const events: TraceEvent[] = [];
  let seq = 1;
  let ts = 1000;

  // 1. Extract DOM selectors if mentioned (#id, [data-testid="..."])
  const selectorSet = new Set<string>();
  const testIdMatches = text.matchAll(/\[data-testid=["']([A-Za-z0-9_-]+)["']\]/g);
  for (const m of testIdMatches) {
    selectorSet.add(`[data-testid="${m[1]}"]`);
  }
  const idMatches = text.matchAll(/(?:^|[\s(`])(#[A-Za-z][A-Za-z0-9_-]{1,40})\b/g);
  for (const m of idMatches) {
    if (m[1] && !/^#[0-9a-f]{3,8}$/i.test(m[1])) selectorSet.add(m[1]);
  }
  for (const sel of [...selectorSet].slice(0, 4)) {
    events.push({
      id: `log-ev-${seq++}`,
      timestampMs: (ts += 120),
      kind: 'click',
      selector: sel,
    });
  }

  // 2. Extract HTTP network lines:
  //    - Generic: "POST /api/orders 500", "GET /api/user -> 401"
  //    - ReproSnap Markdown: "`[fetch] POST 500` https://api.example.com/v1/checkout (142ms)"
  const seenHttpKeys = new Set<string>();
  const recordHttpEvent = (method: string, url: string, status: number, matchText: string, matchIndex: number) => {
    const key = `${method}:${url}:${status}`;
    if (seenHttpKeys.has(key)) return;
    seenHttpKeys.add(key);
    const lineStart = text.lastIndexOf('\n', matchIndex) + 1;
    const lineEndIdx = text.indexOf('\n', matchIndex);
    const fullLine = text.slice(lineStart, lineEndIdx === -1 ? text.length : lineEndIdx).trim();
    events.push({
      id: `log-ev-${seq++}`,
      timestampMs: (ts += 90),
      kind: 'network',
      method,
      url,
      status,
      message: matchText.slice(0, 240),
      ...(fullLine && fullLine !== matchText ? { payload: fullLine.slice(0, 400) } : {}),
    });
  };

  const reproSnapHttpMatches = text.matchAll(
    /`?\[(?:fetch|xhr)\]\s*(GET|POST|PUT|PATCH|DELETE)\s+([45]\d{2}|200|201)`?\s+(\/[^\s"'<>)]+|https?:\/\/[^\s"'<>)]+)/gi
  );
  for (const m of reproSnapHttpMatches) {
    recordHttpEvent((m[1] ?? 'GET').toUpperCase(), m[3] ?? '/api/unknown', Number(m[2] ?? 500), m[0], m.index ?? 0);
  }

  const httpMatches = text.matchAll(
    /\b(GET|POST|PUT|PATCH|DELETE)\s+(\/[^\s"'<>)]+|https?:\/\/[^\s"'<>)]+)(?:[^\n]{0,40}?\b([45]\d{2}|200|201)\b)?/gi
  );
  for (const m of httpMatches) {
    recordHttpEvent((m[1] ?? 'GET').toUpperCase(), m[2] ?? '/api/unknown', m[3] ? Number(m[3]) : 500, m[0], m.index ?? 0);
  }

  // 3. Extract console/runtime error lines AND lines containing credentials/PII so local masking audits them.
  // Keep credential-only lines earlier than HTTP 4xx/5xx failures so they do not overwrite the real primaryFailure.
  const jsExceptionRegex =
    /(?:TypeError|ReferenceError|RangeError|SyntaxError|Error:|Uncaught|Unhandled|\[console\.error\]|\[window\.onerror\]|\[unhandledrejection\])/i;
  const httpStatusLineRegex =
    /(?:\b(?:GET|POST|PUT|PATCH|DELETE)\s+(?:\/[^\s"'<>)]+|https?:\/\/[^\s"'<>)]+)|\[(?:fetch|xhr)\]\s*(?:GET|POST|PUT|PATCH|DELETE)\s+\d{3})/i;
  const runtimeErrorRegex =
    /(?:TypeError|ReferenceError|RangeError|SyntaxError|Error:|Uncaught|Unhandled|\[console\.error\]|\[window\.onerror\]|\[unhandledrejection\]|Conflict|409|500|502|503|401|403|429)/i;
  const credentialRegex =
    /(?:-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----|Authorization:|Bearer\s+|eyJ[A-Za-z0-9_-]+\.|sk-(?:proj-|ant-|svcacct-)?|gsk_[A-Za-z0-9]{16,}|xai-[A-Za-z0-9_-]{16,}|npm_[A-Za-z0-9]{16,}|hf_[A-Za-z0-9]{16,}|SG\.[A-Za-z0-9_-]{10,}|xox[baprs]-[A-Za-z0-9-]{10,}|AIza[0-9A-Za-z_-]{20,}|AKIA[0-9A-Z]{16}|ASIA[0-9A-Z]{16}|gh[pousr]_[A-Za-z0-9_]{16,}|glpat-[A-Za-z0-9_-]{12,}|[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})/i;

  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const credentialOnlyLines = lines
    .filter((l) => credentialRegex.test(l) && !jsExceptionRegex.test(l))
    .slice(0, 4);
  const errorLines = lines
    .filter((l) => runtimeErrorRegex.test(l) && (!httpStatusLineRegex.test(l) || jsExceptionRegex.test(l)))
    .slice(0, 8);

  for (const line of credentialOnlyLines) {
    events.push({
      id: `log-ev-${seq++}`,
      timestampMs: 950 + seq,
      kind: 'console_error',
      message: line.slice(0, 300),
    });
  }

  for (const line of errorLines) {
    events.push({
      id: `log-ev-${seq++}`,
      timestampMs: (ts += 80),
      kind: 'console_error',
      message: line.slice(0, 300),
    });
  }

  // 4. Fallback if raw log is free-form prose
  if (events.length === 0) {
    events.push({
      id: `log-ev-${seq++}`,
      timestampMs: (ts += 100),
      kind: 'console_error',
      message: text.slice(0, 300) || 'Reported runtime bug',
    });
  }

  return {
    traceId: `custom-bug-${now}`,
    pageUrl,
    capturedAt: new Date(now).toISOString(),
    events,
  };
}
