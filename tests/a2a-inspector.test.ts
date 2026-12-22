import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { inspectAgentCardPayload } from '../src/entities/repro-trace/a2a-inspector.ts';

describe('A2A Peer Inspector', () => {
  it('scores our own .well-known/agent-card.json at 100/100 compatible', () => {
    const raw = JSON.parse(
      readFileSync(resolve(process.cwd(), 'public/.well-known/agent-card.json'), 'utf8')
    ) as Record<string, unknown>;

    const report = inspectAgentCardPayload('https://reproweb-agent.vercel.app/.well-known/agent-card.json', raw);
    expect(report.compatible).toBe(true);
    expect(report.score).toBe(100);
    expect(report.skillCount).toBe(3);
    expect(report.supportsStreaming).toBe(false);
    expect(report.supportsByok).toBe(true);
    expect(report.warnings).toEqual([]);
  });

  it('flags missing skills and securitySchemes on incomplete peer cards', () => {
    const report = inspectAgentCardPayload('https://incomplete.example.com/.well-known/agent-card.json', {
      name: 'Minimal Bot',
    });
    expect(report.compatible).toBe(false);
    expect(report.score).toBeLessThan(60);
    expect(report.warnings.length).toBeGreaterThanOrEqual(2);
  });
});
