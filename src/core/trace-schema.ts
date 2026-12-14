export type TraceEventKind = 'click' | 'input' | 'navigation' | 'network' | 'console_error';

export interface ReproTraceEvent {
  id: string;
  timestampMs: number;
  kind: TraceEventKind;
  selector?: string;
  text?: string;
  url?: string;
  method?: string;
  status?: number;
  message?: string;
  headers?: Record<string, string>;
  payload?: string;
}

export interface ReproTrace {
  traceId: string;
  pageUrl: string;
  capturedAt: string;
  userAgent?: string;
  events: ReproTraceEvent[];
}

export interface MaskingFinding {
  ruleId: string;
  count: number;
}

export interface MaskingResult<T> {
  masked: T;
  totalRedactions: number;
  findings: MaskingFinding[];
}

export interface CausalSummary {
  traceId: string;
  pageUrl: string;
  primaryFailure: ReproTraceEvent | null;
  windowMs: number;
  causalEvents: ReproTraceEvent[];
  duplicateRequests: Array<{ method: string; url: string; count: number }>;
}

export type AuditVerdict = 'APPROVED_CHECKPOINT' | 'REJECTED_GATE' | 'ESCALATE_HUMAN';

export interface TimelineStep {
  step: number;
  timestamp: string;
  agent: string;
  event: string;
  status: 'pass' | 'fail' | 'info';
  summary: string;
  metrics?: Record<string, string | number | boolean>;
}

export interface SlyDataPolicyEvent {
  agent: string;
  key: string;
  action: 'allowed' | 'blocked';
  reason: string;
}

export interface AuditRun {
  runId: string;
  mode: 'byok' | 'sandbox_fallback' | 'dry_run';
  verdict: AuditVerdict;
  totalRedactions: number;
  unmaskedSecretCount: number;
  auditSealSha256?: string;
  networkName?: string;
  frontMan?: string;
  stepsExecuted?: number;
  maxSteps?: number;
  slyDataEvents?: SlyDataPolicyEvent[];
  timeline: TimelineStep[];
  generatedSpec?: string;
}
