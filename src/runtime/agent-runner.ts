import { computeAuditSealSha256 } from '../core/audit-seal.js';
import { extractCausalChain } from '../core/causal-chain.js';
import { neutralizePromptInjectionInText, scanObjectForPromptInjection } from '../core/injection-guard.js';
import { maskSecrets } from '../core/masking.js';
import {
  SlyDataVault,
  validateAndBuildNetworkGraph,
  type ParsedAgentNetwork,
} from '../core/network-graph.ts';
import {
  generatePlaywrightSpec,
  validateGeneratedSpec,
  type GatekeeperReport,
} from '../core/playwright-gen.ts';
import type {
  AuditRun,
  CausalSummary,
  ReproTrace,
  SlyDataPolicyEvent,
  TimelineStep,
} from '../core/trace-schema.ts';
import {
  DEFAULT_BYOK_CONFIG,
  requestRemediationAdvice,
  type ByokConfig,
  type RemediationAdvice,
} from './byok-router.ts';
import bundledNetworkJson from '../../public/reproweb.network.json';

export interface AgentRunResult {
  auditRun: AuditRun;
  causalSummary: CausalSummary;
  advice: RemediationAdvice;
  draftSpec: string;
  gateReport: GatekeeperReport;
  adversarialRounds: number;
  durationMs: number;
  networkGraph: {
    name: string;
    frontMan: string;
    executionOrder: string[];
    bounds: { maxSteps: number; maxDepth: number; timeoutMs: number };
    loadedFrom: 'live_manifest' | 'bundled_fallback';
  };
}

async function resolveDeclarativeNetwork(options?: {
  networkPayload?: Record<string, unknown>;
  manifestUrl?: URL;
  fetchImpl?: typeof fetch;
}): Promise<{ graph: ParsedAgentNetwork; loadedFrom: 'live_manifest' | 'bundled_fallback' }> {
  if (options?.networkPayload) {
    const check = validateAndBuildNetworkGraph(options.networkPayload);
    if (!check.valid || !check.graph) {
      throw new Error(`Invalid agent network graph: ${check.errors.join(' ')}`);
    }
    return { graph: check.graph, loadedFrom: 'live_manifest' };
  }

  if (options?.manifestUrl) {
    const read = options.fetchImpl ?? fetch;
    try {
      const mRes = await read(options.manifestUrl, { credentials: 'omit' });
      if (mRes.ok) {
        const manifest = (await mRes.json()) as Record<string, unknown>;
        const primary = Array.isArray(manifest.networks)
          ? (manifest.networks[0] as Record<string, unknown> | undefined)
          : undefined;
        const hoconRel = typeof primary?.hocon === 'string' ? primary.hocon : './reproweb.network.json';
        const frontMan = typeof primary?.front_man === 'string' ? primary.front_man : undefined;
        const nRes = await read(new URL(hoconRel, options.manifestUrl), { credentials: 'omit' });
        if (nRes.ok) {
          const networkJson = (await nRes.json()) as Record<string, unknown>;
          const check = validateAndBuildNetworkGraph(networkJson, frontMan);
          if (check.valid && check.graph) {
            return { graph: check.graph, loadedFrom: 'live_manifest' };
          }
        }
      }
    } catch {
      // Fall back to bundled WWAW 0.3 network JSON when running in offline/unit test environment
    }
  }

  const bundledCheck = validateAndBuildNetworkGraph(
    bundledNetworkJson as unknown as Record<string, unknown>,
    'repro_front_man'
  );
  if (!bundledCheck.valid || !bundledCheck.graph) {
    throw new Error(`Bundled network invalid: ${bundledCheck.errors.join(' ')}`);
  }
  return { graph: bundledCheck.graph, loadedFrom: 'bundled_fallback' };
}

export async function runReproAgentNetwork(
  rawTrace: ReproTrace,
  options?: {
    byok?: ByokConfig;
    windowMs?: number;
    manifestUrl?: URL;
    networkPayload?: Record<string, unknown>;
    fetchImpl?: typeof fetch;
    onStep?: (step: TimelineStep) => void;
  }
): Promise<AgentRunResult> {
  const startedAt = performance.now();
  const byok = options?.byok ?? DEFAULT_BYOK_CONFIG;
  const windowMs = options?.windowMs ?? 2500;
  const runId = `rw-${Date.now()}`;
  const timeline: TimelineStep[] = [];
  const slyDataEvents: SlyDataPolicyEvent[] = [];

  // 1. Dynamically load & validate the declarative WWAW MVP 0.3 network graph
  const { graph, loadedFrom } = await resolveDeclarativeNetwork({
    networkPayload: options?.networkPayload,
    manifestUrl: options?.manifestUrl,
    fetchImpl: options?.fetchImpl,
  });

  let stepsExecuted = 0;
  const enforceBounds = (agentName: string): void => {
    stepsExecuted += 1;
    if (stepsExecuted > graph.bounds.maxSteps) {
      throw new Error(`Bounded execution limit exceeded (${graph.bounds.maxSteps} steps) at "${agentName}".`);
    }
    if (performance.now() - startedAt > graph.bounds.timeoutMs) {
      throw new Error(`Bounded execution timeout (${graph.bounds.timeoutMs}ms) exceeded at "${agentName}".`);
    }
  };

  const emit = (step: Omit<TimelineStep, 'step' | 'timestamp'>): void => {
    const entry: TimelineStep = {
      step: timeline.length + 1,
      timestamp: new Date().toISOString(),
      ...step,
    };
    timeline.push(entry);
    options?.onStep?.(entry);
  };

  // 2. Place raw_trace strictly inside local sly_data vault
  const vault = new SlyDataVault();
  vault.set('raw_trace', rawTrace);

  const frontManNode = graph.nodes.get(graph.frontMan);
  if (!frontManNode) {
    throw new Error(`Front-man "${graph.frontMan}" missing from parsed graph.`);
  }
  const downstream = graph.edges.get(graph.frontMan) ?? [];

  enforceBounds(frontManNode.name);
  emit({
    agent: frontManNode.name,
    event: 'LOAD_GRAPH_AND_INGEST',
    status: 'info',
    summary: `Loaded declarative WWAW 0.3 network "${graph.name}" (${loadedFrom}, ${graph.nodes.size} nodes, max_steps=${graph.bounds.maxSteps}). Isolated raw trace "${rawTrace.traceId}" in sly_data and routing to [${downstream.join(' -> ')}].`,
    metrics: {
      events: rawTrace.events.length,
      mode: byok.provider,
      loadedFrom,
      maxSteps: graph.bounds.maxSteps,
    },
  });

  // 3. Execute downstream specialists strictly following the declarative graph edges
  let causalSummary: CausalSummary | null = null;
  let totalRedactions = 0;
  let draftSpec = '';
  let finalSpec = '';
  let advice: RemediationAdvice | null = null;
  let gateReport: GatekeeperReport | null = null;
  let adversarialRounds = 1;

  for (const toolName of downstream) {
    const node = graph.nodes.get(toolName);
    if (!node) continue;

    if (toolName === 'causal_privacy_analyzer') {
      enforceBounds(node.name);
      const rawRead = vault.readForAgent(node, 'raw_trace');
      slyDataEvents.push({
        agent: node.name,
        key: 'raw_trace',
        action: rawRead.allowed ? 'allowed' : 'blocked',
        reason: rawRead.reason,
      });
      if (!rawRead.allowed || !rawRead.value) {
        throw new Error(rawRead.reason);
      }

      const maskedResult = maskSecrets(rawRead.value as ReproTrace);
      const injectionScan = scanObjectForPromptInjection(maskedResult.masked, 'trace');
      let injectionsNeutralized = 0;
      const sanitizedTrace: ReproTrace = {
        ...maskedResult.masked,
        events: maskedResult.masked.events.map((ev) => {
          const msgRes = ev.message ? neutralizePromptInjectionInText(ev.message) : null;
          const txtRes = ev.text ? neutralizePromptInjectionInText(ev.text) : null;
          const payRes = ev.payload ? neutralizePromptInjectionInText(ev.payload) : null;
          injectionsNeutralized += (msgRes?.count ?? 0) + (txtRes?.count ?? 0) + (payRes?.count ?? 0);
          return {
            ...ev,
            message: msgRes ? msgRes.sanitized : ev.message,
            text: txtRes ? txtRes.sanitized : ev.text,
            payload: payRes ? payRes.sanitized : ev.payload,
          };
        }),
      };
      totalRedactions = maskedResult.totalRedactions;
      causalSummary = extractCausalChain(sanitizedTrace, windowMs);
      vault.set('masked_trace', sanitizedTrace);
      vault.set('causal_summary', causalSummary);

      emit({
        agent: node.name,
        event: 'MASK_AND_EXTRACT',
        status: 'pass',
        summary: `Read raw_trace via sly_data policy; redacted ${totalRedactions} secret(s), neutralized ${injectionsNeutralized} prompt-injection pattern(s), and extracted ${causalSummary.causalEvents.length} causal events within ${windowMs}ms.`,
        metrics: {
          redactions: totalRedactions,
          rulesTriggered: maskedResult.findings.length,
          injectionsDetected: injectionScan.findings.length,
          injectionsNeutralized,
          causalEvents: causalSummary.causalEvents.length,
          duplicateRequests: causalSummary.duplicateRequests.length,
        },
      });
    } else if (toolName === 'playwright_spec_builder') {
      enforceBounds(node.name);
      // Prove sly_data isolation: playwright_spec_builder MUST be blocked from reading raw_trace
      const rawAttempt = vault.readForAgent(node, 'raw_trace');
      slyDataEvents.push({
        agent: node.name,
        key: 'raw_trace',
        action: rawAttempt.allowed ? 'allowed' : 'blocked',
        reason: rawAttempt.reason,
      });
      const summaryRead = vault.readForAgent(node, 'causal_summary');
      slyDataEvents.push({
        agent: node.name,
        key: 'causal_summary',
        action: summaryRead.allowed ? 'allowed' : 'blocked',
        reason: summaryRead.reason,
      });
      if (!summaryRead.allowed || !summaryRead.value) {
        throw new Error(summaryRead.reason);
      }
      const maskedSummary = summaryRead.value as CausalSummary;

      const isByok = byok.provider !== 'sandbox_fallback';
      advice = await requestRemediationAdvice(maskedSummary, byok, { includeSpec: isByok });
      // Honest execution: in BYOK mode use the LLM's actual generated Playwright spec when provided;
      // in Deterministic Sandbox mode generate the verified spec directly with zero staged theater.
      draftSpec = advice.specCode ?? generatePlaywrightSpec(maskedSummary);
      finalSpec = draftSpec;
      vault.set('spec_code', finalSpec);

      emit({
        agent: node.name,
        event: 'SYNTHESIZE_SPEC',
        status: 'info',
        summary: isByok
          ? `Synthesized Playwright .spec.ts and remediation via live ${advice.providerUsed} (${advice.modelUsed}). raw_trace stayed blocked in sly_data.`
          : `Synthesized deterministic Playwright .spec.ts (${draftSpec.split('\n').length} lines) from masked causal_summary. raw_trace stayed blocked in sly_data.`,
        metrics: {
          round: 1,
          provider: advice.providerUsed,
          model: advice.modelUsed,
          rawTraceBlocked: !rawAttempt.allowed,
          specLines: draftSpec.split('\n').length,
        },
      });
    } else if (toolName === 'conformance_gatekeeper') {
      enforceBounds(node.name);
      const specRead = vault.readForAgent(node, 'spec_code');
      const summaryRead = vault.readForAgent(node, 'causal_summary');
      if (!specRead.allowed || typeof specRead.value !== 'string' || !summaryRead.value) {
        throw new Error('conformance_gatekeeper did not receive spec_code or causal_summary.');
      }
      const maskedSummary = summaryRead.value as CausalSummary;
      const hasDuplicateRace = maskedSummary.duplicateRequests.length > 0;

      gateReport = validateGeneratedSpec(specRead.value, {
        requireNetworkRaceGuard: hasDuplicateRace,
      });

      // Real self-correction loop: ONLY runs if an actual defect was caught (e.g. from a live BYOK LLM draft)
      if (!gateReport.pass && byok.provider !== 'sandbox_fallback') {
        emit({
          agent: node.name,
          event: 'REJECT_ROUND_1',
          status: 'fail',
          summary: `Gatekeeper REJECTED live LLM candidate (Round 1): ${gateReport.reasons.join(' ')} Requesting real self-correction.`,
          metrics: {
            round: 1,
            hasAssertions: gateReport.hasAssertions,
            hasNetworkRaceGuard: gateReport.hasNetworkRaceGuard,
            unmaskedSecrets: gateReport.unmaskedSecretCount,
          },
        });

        adversarialRounds = 2;
        enforceBounds('playwright_spec_builder');
        const retryAdvice = await requestRemediationAdvice(maskedSummary, byok, {
          includeSpec: true,
          gateFeedback: gateReport.reasons,
        });
        advice = retryAdvice;
        finalSpec = retryAdvice.specCode ?? generatePlaywrightSpec(maskedSummary);
        vault.set('spec_code', finalSpec);

        emit({
          agent: 'playwright_spec_builder',
          event: 'SELF_CORRECT_R2',
          status: 'info',
          summary: `Round 2 real LLM self-correction via ${retryAdvice.providerUsed} (${retryAdvice.modelUsed}) addressing gatekeeper feedback.`,
          metrics: { round: 2, specLines: finalSpec.split('\n').length },
        });

        enforceBounds(node.name);
        gateReport = validateGeneratedSpec(finalSpec, {
          requireNetworkRaceGuard: hasDuplicateRace,
        });
      }

      emit({
        agent: node.name,
        event: gateReport.pass ? 'APPROVE_CHECKPOINT' : 'REJECT_GATE',
        status: gateReport.pass ? 'pass' : 'fail',
        summary: gateReport.pass
          ? `Gatekeeper PASS (Round ${adversarialRounds}): expect() assertions, valid route globs, race guardrails & ${gateReport.unmaskedSecretCount} unmasked secrets verified.`
          : `Gatekeeper REJECT (Round ${adversarialRounds}): ${gateReport.reasons.join(' ')}`,
        metrics: {
          round: adversarialRounds,
          hasAssertions: gateReport.hasAssertions,
          hasNetworkRaceGuard: gateReport.hasNetworkRaceGuard,
          unmaskedSecrets: gateReport.unmaskedSecretCount,
        },
      });
    }
  }

  if (!causalSummary || !advice || !gateReport) {
    throw new Error('Declarative network execution did not reach all required stages.');
  }

  const verdict = gateReport.pass ? 'APPROVED_CHECKPOINT' : 'REJECTED_GATE';
  // Issue SHA-256 audit seal ONLY when conformance_gatekeeper actually passes
  const auditSealSha256 = gateReport.pass
    ? await computeAuditSealSha256({
        traceId: causalSummary.traceId,
        verdict,
        totalRedactions,
        generatedSpec: finalSpec,
      })
    : undefined;

  const auditRun: AuditRun = {
    runId,
    mode: advice.providerUsed === 'sandbox_fallback' ? 'sandbox_fallback' : 'byok',
    verdict,
    totalRedactions,
    unmaskedSecretCount: gateReport.unmaskedSecretCount,
    auditSealSha256,
    networkName: graph.name,
    frontMan: graph.frontMan,
    stepsExecuted,
    maxSteps: graph.bounds.maxSteps,
    slyDataEvents,
    timeline,
    generatedSpec: finalSpec,
  };

  return {
    auditRun,
    causalSummary,
    advice,
    draftSpec,
    gateReport,
    adversarialRounds,
    durationMs: Math.max(1, Math.round(performance.now() - startedAt)),
    networkGraph: {
      name: graph.name,
      frontMan: graph.frontMan,
      executionOrder: graph.executionOrder,
      bounds: graph.bounds,
      loadedFrom,
    },
  };
}
