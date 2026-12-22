import { afterEach, describe, expect, it, vi } from 'vitest';
import { SAMPLE_TRACE_FIXTURES } from '../src/entities/repro-trace/sample-traces.ts';
import { runReproAgentNetwork } from '../src/features/agent-runtime/agent-runner.ts';
import { ByokSetupError } from '../src/features/agent-runtime/byok-router.ts';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('ReproWeb Agent Declarative WWAW 0.3 Runtime', () => {
  it('loads declarative network graph, enforces sly_data isolation, and emits SHA-256 sealed APPROVED_CHECKPOINT in sandbox mode', async () => {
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
    ]);
    expect(result.adversarialRounds).toBe(1);
    expect(result.auditRun.verdict).toBe('APPROVED_CHECKPOINT');
    expect(result.auditRun.unmaskedSecretCount).toBe(0);
    expect(result.auditRun.auditSealSha256).toMatch(/^[a-f0-9]{64}$/);
    expect(result.auditRun.totalRedactions).toBeGreaterThanOrEqual(4);
    expect(result.auditRun.generatedSpec).toContain('expect(observedCalls).toBe(1);');
    expect(result.auditRun.generatedSpec).toContain('redacted@example.invalid');
    expect(result.auditRun.generatedSpec).toContain('expect(consoleErrors).toEqual([]);');
    expect(result.auditRun.slyDataEvents).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ agent: 'causal_privacy_analyzer', key: 'raw_trace', action: 'allowed' }),
        expect.objectContaining({ agent: 'playwright_spec_builder', key: 'raw_trace', action: 'blocked' }),
      ])
    );
    expect(result.advice.rootCause).toContain('POST /api/checkout');
  });

  it('halts with ByokSetupError when a BYOK provider is selected with an empty API key (WWAW 0.3 RFC 2119 MUST)', async () => {
    const authFixture = SAMPLE_TRACE_FIXTURES[1];
    expect(authFixture).toBeDefined();
    if (!authFixture) return;

    await expect(
      runReproAgentNetwork(authFixture.trace, {
        byok: {
          provider: 'mozilla_otari',
          model: 'openai/gpt-4o-mini',
          apiKey: '',
        },
      })
    ).rejects.toThrow(ByokSetupError);
  });

  it('executes a real Round 2 LLM self-correction ONLY when a live BYOK candidate fails conformance_gatekeeper', async () => {
    const checkoutFixture = SAMPLE_TRACE_FIXTURES[0];
    expect(checkoutFixture).toBeDefined();
    if (!checkoutFixture) return;

    const weakSpec = "import { test, expect } from '@playwright/test';\ntest('weak', async ({ page }) => { expect(true).toBe(true); });";
    const fixedSpec =
      "import { test, expect } from '@playwright/test';\ntest('fixed', async ({ page }) => { let observedCalls = 0; await page.route('**/api/checkout', async r => { observedCalls++; await r.continue(); }); expect(observedCalls).toBe(1); });";

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          choices: [{ message: { content: JSON.stringify({ rootCause: 'Race', recommendedFix: 'Lock', specCode: weakSpec }) } }],
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          choices: [{ message: { content: JSON.stringify({ rootCause: 'Race', recommendedFix: 'Lock', specCode: fixedSpec }) } }],
        }),
      });
    vi.stubGlobal('fetch', fetchMock);

    const result = await runReproAgentNetwork(checkoutFixture.trace, {
      byok: {
        provider: 'mozilla_otari',
        model: 'openai/gpt-4o-mini',
        apiKey: 'otari-live-key',
        baseUrl: 'https://eu.api.otari.ai/api/v1',
      },
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe('https://eu.api.otari.ai/api/v1/chat/completions');
    expect(result.adversarialRounds).toBe(2);
    expect(result.auditRun.mode).toBe('byok');
    expect(result.auditRun.verdict).toBe('APPROVED_CHECKPOINT');
    expect(result.auditRun.auditSealSha256).toMatch(/^[a-f0-9]{64}$/);
    expect(result.auditRun.timeline.some((s) => s.event === 'REJECT_ROUND_1')).toBe(true);
    expect(result.auditRun.timeline.some((s) => s.event === 'SELF_CORRECT_R2')).toBe(true);
  });
});
