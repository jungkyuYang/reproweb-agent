import { memo } from 'react';
import type { FederatedPeerRunResult, PeerCompositionResult } from '../../entities/repro-trace/peer-composer.js';
import type { TimelineStep } from '../../entities/repro-trace/trace-schema.js';
import type { AgentChatMessage } from '../../features/agent-runtime/agent-chat.js';
import type { AgentRunResult } from '../../features/agent-runtime/agent-runner.js';
import { NetworkTopologyGraph } from './NetworkTopologyGraph.tsx';
import { EmptyState, Panel, StatusBadge } from '../../shared/ui/Primitives.tsx';

export interface TopologyTracePanelProps {
  liveSteps: TimelineStep[];
  result: AgentRunResult | null;
  peerComposed: PeerCompositionResult | null;
  federatedRun: FederatedPeerRunResult | null;
  running: boolean;
  isBusy: boolean;
  onRunSampleCheckout: () => void;
  chatMessages: AgentChatMessage[];
  chatInput: string;
  onChatInputChange: (value: string) => void;
  onSendChat: () => void;
  chatBusy: boolean;
  chatError: string | null;
}

export const TopologyTracePanel = memo(function TopologyTracePanel({
  liveSteps,
  result,
  peerComposed,
  federatedRun,
  running,
  isBusy,
  onRunSampleCheckout,
  chatMessages,
  chatInput,
  onChatInputChange,
  onSendChat,
  chatBusy,
  chatError,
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

      <section className="agent-chat-box" aria-label="ReproWeb Agent Chat">
        <div className="agent-chat-head">
          <strong>Ask <code>repro_front_man</code> (Grounded Site Tools)</strong>
          <span className="muted">Calls <code>website_diagnose_browser_trace</code> · <code>website_verify_audit_seal</code></span>
        </div>
        {chatMessages.length > 0 && (
          <div className="agent-chat-log" role="log" aria-live="polite">
            {chatMessages.map((msg) => (
              <div key={msg.id} className={`agent-chat-msg role-${msg.role}`}>
                <span className="agent-chat-role">
                  {msg.role === 'user'
                    ? 'You'
                    : msg.role === 'tool'
                      ? `Tool · ${msg.toolName ?? 'site_action'}`
                      : 'ReproWeb Agent'}
                </span>
                <p>{msg.content}</p>
              </div>
            ))}
          </div>
        )}
        {chatError && (
          <p className="agent-chat-error" role="alert">
            {chatError}
          </p>
        )}
        <div className="agent-chat-composer">
          <textarea
            id="agent-chat-input"
            className="agent-chat-input"
            data-agent-check="input"
            rows={2}
            aria-label="Ask ReproWeb Agent"
            placeholder="Ask ReproWeb Agent to diagnose a browser bug, redact secrets, or verify the audit seal..."
            value={chatInput}
            onChange={(e) => onChatInputChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                if (!chatBusy && !isBusy) onSendChat();
              }
            }}
          />
          <button
            type="button"
            className="ghost-btn agent-chat-send"
            data-agent-check="send"
            disabled={chatBusy || isBusy}
            onClick={onSendChat}
          >
            {chatBusy ? 'Thinking…' : 'Send'}
          </button>
        </div>
      </section>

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
