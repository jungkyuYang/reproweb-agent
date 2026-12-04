import { extractCausalChain } from '../core/causal-chain.ts';
import { maskSecrets } from '../core/masking.ts';
import { generatePlaywrightSpec, validateGeneratedSpec } from '../core/playwright-gen.ts';
import type { AuditRun, CausalSummary, ReproTrace, TimelineStep } from '../core/trace-schema.ts';
import {
  DEFAULT_BYOK_CONFIG,
  requestRemediationAdvice,
  type ByokConfig,
  type RemediationAdvice,
} from './byok-router.ts';

export interface AgentRunResult {
  auditRun: AuditRun;
  causalSummary: CausalSummary;
  advice: RemediationAdvice;
  draftSpec: string;
  adversarialRounds: number;
  durationMs: number;
}

export async function runReproAgentNetwork(
  rawTrace: ReproTrace,
  options?: {
    byok?: ByokConfig;
    windowMs?: number;
    onStep?: (step: TimelineStep) => void;
  }
): Promise<AgentRunResult> {
  const startedAt = performance.now();
  const byok = options?.byok ?? DEFAULT_BYOK_CONFIG;
  const windowMs = options?.windowMs ?? 2500;
  const runId = `rw-${Date.now()}`;
  const timeline: TimelineStep[] = [];

  const emit = (step: Omit<TimelineStep, 'step' | 'timestamp'>): void => {
    const entry: TimelineStep = {
      step: timeline.length + 1,
      timestamp: new Date().toISOString(),
      ...step,
    };
    timeline.push(entry);
    options?.onStep?.(entry);
  };

  // Step 1: Front-Man accepts trace
  emit({
    agent: 'repro_front_man',
    event: 'INGEST_TRACE',
    status: 'info',
    summary: `Accepted trace "${rawTrace.traceId}" (${rawTrace.events.length} events). Delegating to local privacy masker first.`,
    metrics: { events: rawTrace.events.length, mode: byok.provider },
  });

  // Step 2: Zero-Leak Local Privacy Masking + Causal Extraction
  const { masked, totalRedactions, findings } = maskSecrets(rawTrace);
  const causalSummary = extractCausalChain(masked, windowMs);
  const hasDuplicateRace = causalSummary.duplicateRequests.length > 0;

  emit({
    agent: 'causal_privacy_analyzer',
    event: 'MASK_AND_EXTRACT',
    status: 'pass',
    summary: `Redacted ${totalRedactions} secret(s) locally before reasoning; extracted ${causalSummary.causalEvents.length} causal events within ${windowMs}ms.`,
    metrics: {
      redactions: totalRedactions,
      rulesTriggered: findings.length,
      causalEvents: causalSummary.causalEvents.length,
      duplicateRequests: causalSummary.duplicateRequests.length,
    },
  });

  // Step 3 (Round 1): Draft Spec Synthesis + Remediation Advice
  const draftSpec = generatePlaywrightSpec(causalSummary, { hardened: false });
  const advice = await requestRemediationAdvice(causalSummary, byok);
  emit({
    agent: 'playwright_spec_builder',
    event: 'SYNTHESIZE_DRAFT_R1',
    status: 'info',
    summary: `Generated Round 1 Playwright draft and remediation guidance via ${advice.providerUsed} (${advice.modelUsed}).`,
    metrics: {
      round: 1,
      provider: advice.providerUsed,
      specLines: draftSpec.split('\n').length,
    },
  });

  // Step 4 (Round 1): Adversarial Gatekeeper Check
  const gateR1 = validateGeneratedSpec(draftSpec, {
    requireNetworkRaceGuard: hasDuplicateRace,
  });

  let finalSpec = draftSpec;
  let finalGate = gateR1;
  let adversarialRounds = 1;

  if (!gateR1.pass) {
    emit({
      agent: 'conformance_gatekeeper',
      event: 'REJECT_ROUND_1',
      status: 'fail',
      summary: `Adversarial Gatekeeper REJECTED Round 1: ${gateR1.reasons.join(' ')}`,
      metrics: {
        round: 1,
        hasNetworkRaceGuard: gateR1.hasNetworkRaceGuard,
        unmaskedSecrets: gateR1.unmaskedSecretCount,
      },
    });

    // Step 5 (Round 2): Builder hardens spec with page.route() call-count guardrail
    adversarialRounds = 2;
    finalSpec = generatePlaywrightSpec(causalSummary, { hardened: true });
    emit({
      agent: 'playwright_spec_builder',
      event: 'HARDEN_SPEC_R2',
      status: 'info',
      summary:
        'Round 2 Patch: Injected deterministic page.route() interceptor and expect(observedCalls).toBe(1) race-condition assertion.',
      metrics: {
        round: 2,
        specLines: finalSpec.split('\n').length,
      },
    });

    // Step 6 (Round 2): Gatekeeper Re-Verification
    finalGate = validateGeneratedSpec(finalSpec, {
      requireNetworkRaceGuard: hasDuplicateRace,
    });
  }

  emit({
    agent: 'conformance_gatekeeper',
    event: finalGate.pass ? 'APPROVE_CHECKPOINT' : 'REJECT_GATE',
    status: finalGate.pass ? 'pass' : 'fail',
    summary: finalGate.pass
      ? `Deterministic Gatekeeper PASS (Round ${adversarialRounds}): expect() assertions & race guardrails verified with 0 unmasked secrets.`
      : `Gatekeeper REJECT: ${finalGate.reasons.join(' ')}`,
    metrics: {
      round: adversarialRounds,
      hasAssertions: finalGate.hasAssertions,
      hasNetworkRaceGuard: finalGate.hasNetworkRaceGuard,
      unmaskedSecrets: finalGate.unmaskedSecretCount,
    },
  });

  const auditRun: AuditRun = {
    runId,
    mode: advice.providerUsed === 'sandbox_fallback' ? 'sandbox_fallback' : 'byok',
    verdict: finalGate.pass ? 'APPROVED_CHECKPOINT' : 'REJECTED_GATE',
    totalRedactions,
    timeline,
    generatedSpec: finalSpec,
  };

  return {
    auditRun,
    causalSummary,
    advice,
    draftSpec,
    adversarialRounds,
    durationMs: Math.max(1, Math.round(performance.now() - startedAt)),
  };
}
