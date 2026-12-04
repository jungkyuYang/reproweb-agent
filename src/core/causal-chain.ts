import type { CausalSummary, ReproTrace, ReproTraceEvent } from './trace-schema.ts';

function isFailureEvent(ev: ReproTraceEvent): boolean {
  if (ev.kind === 'console_error') return true;
  if (ev.kind === 'network' && typeof ev.status === 'number' && ev.status >= 400) return true;
  return false;
}

export function extractCausalChain(trace: ReproTrace, windowMs = 2500): CausalSummary {
  const sorted = [...trace.events].sort((a, b) => a.timestampMs - b.timestampMs);

  let primaryFailure: ReproTraceEvent | null = null;
  for (let i = sorted.length - 1; i >= 0; i -= 1) {
    const candidate = sorted[i];
    if (candidate && isFailureEvent(candidate)) {
      primaryFailure = candidate;
      break;
    }
  }

  const causalEvents = primaryFailure
    ? sorted.filter(
        (ev) =>
          ev.timestampMs <= primaryFailure.timestampMs &&
          ev.timestampMs >= primaryFailure.timestampMs - windowMs
      )
    : sorted;

  const requestCounts = new Map<string, { method: string; url: string; count: number }>();
  for (const ev of causalEvents) {
    if (ev.kind === 'network' && ev.url) {
      const method = (ev.method ?? 'GET').toUpperCase();
      const key = `${method} ${ev.url}`;
      const existing = requestCounts.get(key);
      if (existing) {
        existing.count += 1;
      } else {
        requestCounts.set(key, { method, url: ev.url, count: 1 });
      }
    }
  }

  const duplicateRequests = [...requestCounts.values()].filter((r) => r.count > 1);

  return {
    traceId: trace.traceId,
    pageUrl: trace.pageUrl,
    primaryFailure,
    windowMs,
    causalEvents,
    duplicateRequests,
  };
}
