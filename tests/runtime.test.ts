import { describe, expect, it } from 'vitest';
import { SAMPLE_TRACE_FIXTURES } from '../src/fixtures/sample-traces.ts';
import { runReproAgentNetwork } from '../src/runtime/agent-runner.ts';

describe('ReproWeb Agent End-to-End Runtime', () => {
  it('executes all 4 agents in deterministic sandbox mode and emits APPROVED_CHECKPOINT', async () => {
    const checkoutFixture = SAMPLE_TRACE_FIXTURES[0];
    expect(checkoutFixture).toBeDefined();
    if (!checkoutFixture) return;

    const streamedAgents: string[] = [];
    const result = await runReproAgentNetwork(checkoutFixture.trace, {
      onStep: (step) => streamedAgents.push(step.agent),
    });

    expect(streamedAgents).toEqual([
      'repro_front_man',
      'causal_privacy_analyzer',
      'playwright_spec_builder',
      'conformance_gatekeeper',
      'playwright_spec_builder',
      'conformance_gatekeeper',
    ]);
    expect(result.adversarialRounds).toBe(2);
    expect(result.auditRun.verdict).toBe('APPROVED_CHECKPOINT');
    expect(result.auditRun.totalRedactions).toBeGreaterThanOrEqual(4);
    expect(result.draftSpec).not.toContain('expect(observedCalls).toBe(1);');
    expect(result.auditRun.generatedSpec).toContain('expect(observedCalls).toBe(1);');
    expect(result.auditRun.generatedSpec).toContain('expect(consoleErrors).toEqual([]);');
    expect(result.advice.rootCause).toContain('POST /api/checkout');
  });

  it('safely falls back to deterministic sandbox when BYOK provider has no API key', async () => {
    const authFixture = SAMPLE_TRACE_FIXTURES[1];
    expect(authFixture).toBeDefined();
    if (!authFixture) return;

    const result = await runReproAgentNetwork(authFixture.trace, {
      byok: {
        provider: 'mozilla_otari',
        model: 'auto',
        apiKey: '',
      },
    });

    expect(result.auditRun.mode).toBe('sandbox_fallback');
    expect(result.auditRun.verdict).toBe('APPROVED_CHECKPOINT');
    expect(result.advice.fallbackReason).toContain('No API key provided');
  });
});
