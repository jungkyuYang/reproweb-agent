import { memo } from 'react';
import type { FederatedPeerRunResult, PeerCompositionResult } from '../../core/peer-composer.js';
import type { TimelineStep } from '../../core/trace-schema.js';
import type { AgentRunResult } from '../../runtime/agent-runner.js';
import { NetworkTopologyGraph } from '../NetworkTopologyGraph.tsx';
import { EmptyState, Panel, StatusBadge } from '../ui/Primitives.tsx';

export interface TopologyTracePanelProps {
  liveSteps: TimelineStep[];
  result: AgentRunResult | null;
  peerComposed: PeerCompositionResult | null;
  federatedRun: FederatedPeerRunResult | null;
  running: boolean;
  isBusy: boolean;
  onRunSampleCheckout: () => void;
}

export const TopologyTracePanel = memo(function TopologyTracePanel({
  liveSteps,
  result,
  peerComposed,
  federatedRun,
  running,
  isBusy,
  onRunSampleCheckout,
}: TopologyTracePanelProps) {
  return (
    <Panel
      title="2. Declarative Network Topology & Run Trace"
      headerRight={
        result ? (
          <StatusBadge
            variant={result.auditRun.verdict === 'APPROVED_CHECKPOINT' ? 'pass' : 'fail'}
            live
          >
            {result.auditRun.verdict}
          </StatusBadge>
        ) : undefined
      }
    >
      <NetworkTopologyGraph
        liveSteps={liveSteps}
        result={result}
        peerComposed={peerComposed}
        federatedRun={federatedRun}
      />

      {result && (
        <div className="summary-strip">
          <span>Graph: {result.networkGraph.executionOrder.join(' → ')}</span>
          <span>
            Steps: {result.auditRun.stepsExecuted}/{result.auditRun.maxSteps}
          </span>
          <span>Loaded: {result.networkGraph.loadedFrom}</span>
        </div>
      )}

      {running && liveSteps.length === 0 ? (
        <EmptyState variant="loading">
          Running declarative diagnostic graph &amp; local sly_data secret redaction…
        </EmptyState>
      ) : liveSteps.length === 0 ? (
        <EmptyState
          action={
            <button type="button" className="ghost-btn" disabled={isBusy} onClick={onRunSampleCheckout}>
              Run Sample Checkout Race
            </button>
          }
        >
          Select a browser failure scenario and run the declarative network to inspect graph routing, sly_data
          isolation enforcement, redaction counts, and deterministic gatekeeper verification.
        </EmptyState>
      ) : (
        <ol className="timeline">
          {liveSteps.map((st) => (
            <li key={st.step} className={`timeline-item status-${st.status}`}>
              <div className="timeline-head">
                <span className="agent-name">
                  <span aria-hidden="true">
                    {st.status === 'pass' ? '✓ ' : st.status === 'fail' ? '✕ ' : '● '}
                  </span>
                  #{st.step} · {st.agent}
                </span>
                <span className="event-tag">{st.event}</span>
              </div>
              <p>{st.summary}</p>
              {st.metrics && (
                <div className="metric-row">
                  {Object.entries(st.metrics).map(([k, v]) => (
                    <span key={k} className="metric-chip">
                      {k}: <strong>{String(v)}</strong>
                    </span>
                  ))}
                </div>
              )}
            </li>
          ))}
        </ol>
      )}

      {result?.auditRun.slyDataEvents && result.auditRun.slyDataEvents.length > 0 && (
        <div className="advice-box">
          <h3>sly_data Private Context Isolation Log</h3>
          <div className="metric-row">
            {result.auditRun.slyDataEvents.map((ev, idx) => (
              <span key={idx} className="metric-chip">
                {ev.agent} · {ev.key}: <strong>{ev.action.toUpperCase()}</strong>
              </span>
            ))}
          </div>
        </div>
      )}

      {result && (
        <div className="advice-box">
          <h3>Root Cause &amp; Recommended Fix</h3>
          <p>
            <strong>Root Cause:</strong> {result.advice.rootCause}
          </p>
          <p>
            <strong>Recommended Fix:</strong> {result.advice.recommendedFix}
          </p>
          {result.advice.fallbackReason && <p className="muted">{result.advice.fallbackReason}</p>}
        </div>
      )}
    </Panel>
  );
});
