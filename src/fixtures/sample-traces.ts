import type { ReproTrace } from '../core/trace-schema.ts';

export interface SampleTraceFixture {
  id: string;
  label: string;
  badge: string;
  description: string;
  trace: ReproTrace;
}

export const SAMPLE_TRACE_FIXTURES: SampleTraceFixture[] = [
  {
    id: 'checkout-double-submit',
    label: 'Checkout Double-Submit Race',
    badge: '409 Race + 4 Secrets',
    description:
      'Rapid double-click on #pay-btn triggers duplicate POST /api/checkout with raw JWT, API key, email, and card number.',
    trace: {
      traceId: 'repro-checkout-race-001',
      pageUrl: 'https://demo-shop.example.com/checkout',
      capturedAt: '2026-12-04T08:15:00Z',
      events: [
        { id: 'ev-0', timestampMs: 1200, kind: 'click', selector: '#cookie-accept' },
        {
          id: 'ev-1',
          timestampMs: 8000,
          kind: 'input',
          selector: '#customer-email',
          text: 'alex.dev@example.com',
        },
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
          headers: {
            Authorization:
              'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyXzQyIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U',
          },
          message: 'Conflict: duplicate order submission without idempotency key',
        },
      ],
    },
  },
  {
    id: 'auth-401-storm',
    label: 'Auth Token 401 Expiry Storm',
    badge: '401 Retry Loop',
    description:
      'Expired session token causes repeated 401 failures on /api/workspace/sync after filter click, leaking GitHub PAT in payload.',
    trace: {
      traceId: 'repro-auth-401-002',
      pageUrl: 'https://app.example.com/workspace',
      capturedAt: '2026-12-04T08:20:00Z',
      events: [
        { id: 'a-1', timestampMs: 3000, kind: 'click', selector: '[data-testid="sync-now"]' },
        {
          id: 'a-2',
          timestampMs: 3120,
          kind: 'network',
          method: 'POST',
          url: '/api/workspace/sync',
          status: 401,
          payload: 'token=ghp_1234567890abcdef1234567890abcdef',
        },
        {
          id: 'a-3',
          timestampMs: 3400,
          kind: 'network',
          method: 'POST',
          url: '/api/workspace/sync',
          status: 401,
          message: 'Unauthorized: refresh token mutex missing',
        },
        {
          id: 'a-4',
          timestampMs: 3450,
          kind: 'console_error',
          message: 'UnhandledPromiseRejection: Session refresh race condition',
        },
      ],
    },
  },
  {
    id: 'csp-null-crash',
    label: 'Strict CSP & Null DOM Crash',
    badge: 'Runtime TypeError',
    description:
      'Clicking export modal before lazy chunk resolves throws a null reference TypeError in browser runtime.',
    trace: {
      traceId: 'repro-csp-null-003',
      pageUrl: 'https://studio.example.com/editor',
      capturedAt: '2026-12-04T08:25:00Z',
      events: [
        { id: 'c-1', timestampMs: 4100, kind: 'click', selector: '#open-export-modal' },
        { id: 'c-2', timestampMs: 4320, kind: 'click', selector: '#confirm-export' },
        {
          id: 'c-3',
          timestampMs: 4380,
          kind: 'console_error',
          message: "TypeError: Cannot read properties of null (reading 'exportBundle')",
        },
      ],
    },
  },
];
