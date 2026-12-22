import { memo } from 'react';
import type { A2APeerReport } from '../../entities/repro-trace/a2a-inspector.js';
import type {
  FederatedPeerRunResult,
  PeerCompositionResult,
  PeerConsentPreview,
} from '../../entities/repro-trace/peer-composer.js';
import type { AgentRunResult } from '../../features/agent-runtime/agent-runner.js';
import { getRuntimeOrigin } from '../../features/agent-runtime/browser-io.ts';
import { AlertBanner, CodeBlock, Panel, StatusBadge } from '../../shared/ui/Primitives.tsx';

export interface PeerComposerPanelProps {
  peerUrl: string;
  onPeerUrlChange: (url: string) => void;
  peerAction: 'idle' | 'discover' | 'a2a' | 'approve';
  peerError: string | null;
  peerConsent: PeerConsentPreview | null;
  peerComposed: PeerCompositionResult | null;
  federatedRun: FederatedPeerRunResult | null;
  peerReport: A2APeerReport | null;
  result: AgentRunResult | null;
  onDiscoverPeer: (overrideUrl?: string) => void;
  onInspectA2APeer: () => void;
  onSimulateHostilePeer: () => void;
  onApprovePeerConsent: () => void;
  onDenyPeerConsent: () => void;
  onExecuteFederatedPeer: () => void;
}

export const PeerComposerPanel = memo(function PeerComposerPanel({
  peerUrl,
  onPeerUrlChange,
  peerAction,
  peerError,
  peerConsent,
  peerComposed,
  federatedRun,
  peerReport,
  result,
  onDiscoverPeer,
  onInspectA2APeer,
  onSimulateHostilePeer,
  onApprovePeerConsent,
  onDenyPeerConsent,
  onExecuteFederatedPeer,
}: PeerComposerPanelProps) {
  const inspectingPeer = peerAction !== 'idle';

  return (
    <Panel
      title="4. WWAW 0.3 Peer Network Composer & A2A Inspector"
      subtitle="Consent-gated local composition of remote agent-manifest.json networks (BYOK & sly_data isolated)"
      className="peer-panel"
    >
      <div className="action-row">
        <button
          type="button"
          className="ghost-btn"
          onClick={() => onDiscoverPeer(`${getRuntimeOrigin()}/peers/remediation-advisor/agent-manifest.json`)}
          disabled={inspectingPeer}
        >
          Preset: Remediation Advisor Peer (Federated)
        </button>
        <button
          type="button"
          className="ghost-btn"
          onClick={() => onDiscoverPeer(`${getRuntimeOrigin()}/reproweb`)}
          disabled={inspectingPeer}
        >
          Preset: ReproWeb Self Node
        </button>
        <button type="button" className="ghost-btn" onClick={onSimulateHostilePeer} disabled={inspectingPeer}>
          Simulate Hostile Peer (Prompt Injection Defense)
        </button>
      </div>

      <div className="peer-form">
        <input
          type="url"
          className="peer-input"
          aria-label="Peer Agent Network URL"
          value={peerUrl}
          onChange={(e) => onPeerUrlChange(e.target.value)}
          placeholder="https://example-agent.com/network_name"
        />
        <button
          type="button"
          className="run-btn peer-btn"
          onClick={() => onDiscoverPeer()}
          disabled={inspectingPeer}
        >
          {peerAction === 'discover' ? 'Discovering...' : 'Discover Peer (WWAW 0.3)'}
        </button>
        <button type="button" className="ghost-btn" onClick={onInspectA2APeer} disabled={inspectingPeer}>
          {peerAction === 'a2a' ? 'Inspecting...' : 'Inspect A2A Card'}
        </button>
      </div>

      {peerError && <AlertBanner>{peerError}</AlertBanner>}

      {peerConsent && (
        <div className={`advice-box ${peerConsent.injectionScan.clean ? '' : 'advice-box-danger'}`}>
          <h3>
            Peer Consent Gate — {peerConsent.brand}{' '}
            <StatusBadge variant={peerConsent.injectionScan.clean ? 'pass' : 'fail'}>
              {peerConsent.injectionScan.clean
                ? 'Prompt Injection Scan: CLEAN'
                : `INJECTION RISK (${peerConsent.injectionScan.findings.length})`}
            </StatusBadge>
          </h3>
          <p>
            <strong>Origin:</strong> {peerConsent.origin} · <strong>Network:</strong> {peerConsent.networkName} ·{' '}
            <strong>Front-Man:</strong> {peerConsent.frontMan} · <strong>Policy:</strong> {peerConsent.peerPolicyMode}
          </p>
          <p>{peerConsent.description}</p>
          {!peerConsent.injectionScan.clean && (
            <AlertBanner>
              <strong>OWASP Agentic Security Guard Triggered:</strong>
              <ul className="list-compact">
                {peerConsent.injectionScan.findings.map((f, idx) => (
                  <li key={idx}>
                    <code>{f.ruleId}</code> ({f.severity}) at <code>{f.location}</code>: &ldquo;{f.excerpt}&rdquo;
                  </li>
                ))}
              </ul>
            </AlertBanner>
          )}
          <ul>
            {peerConsent.guarantees.map((g, i) => (
              <li key={i}>{g}</li>
            ))}
          </ul>
          <div className="action-row">
            <button
              type="button"
              className="run-btn peer-btn"
              onClick={onApprovePeerConsent}
              disabled={inspectingPeer || !peerConsent.injectionScan.clean}
            >
              {peerConsent.injectionScan.clean
                ? 'Approve Consent & Compose Locally'
                : 'Blocked: High-Severity Prompt Injection'}
            </button>
            <button type="button" className="ghost-btn" onClick={onDenyPeerConsent}>
              Deny
            </button>
          </div>
        </div>
      )}

      {peerComposed && (
        <div className="peer-result">
          <div className="peer-summary">
            <strong>Composed Locally: {peerComposed.networkName}</strong>
            <StatusBadge variant={peerComposed.graphValidation.valid ? 'pass' : 'warn'}>
              {peerComposed.graphValidation.valid ? 'WWAW 0.3 GRAPH VALID' : 'SCHEMA WARNINGS'}
            </StatusBadge>
            <span className="chip">Entry: {peerComposed.frontMan}</span>
            <span className="chip">Nodes: {peerComposed.nodeNames.length}</span>
            <span className="chip">Max Steps: {peerComposed.bounds.maxSteps}</span>
            <span className="chip">BYOK Sent to Peer: NO</span>
            <span className="chip">sly_data Sent to Peer: NO</span>
          </div>
          {peerComposed.executionOrder.length > 0 && (
            <p className="muted">Execution order: {peerComposed.executionOrder.join(' → ')}</p>
          )}
          <div className="action-row">
            <button
              type="button"
              className="run-btn peer-btn"
              onClick={onExecuteFederatedPeer}
              disabled={!peerComposed.graphValidation.valid || !peerComposed.networkInjectionScan.clean || !result}
            >
              {!peerComposed.networkInjectionScan.clean
                ? 'Blocked: Peer Network Injection Risk'
                : result
                  ? 'Execute Federated Peer on Masked Summary'
                  : 'Run Diagnostic Network First to Handoff Masked Summary'}
            </button>
          </div>
          {!peerComposed.graphValidation.valid && (
            <p className="muted">Issues: {peerComposed.graphValidation.errors.join(' | ')}</p>
          )}
        </div>
      )}

      {federatedRun && (
        <div className="advice-box">
          <div className="peer-summary">
            <strong>Federated Execution Complete: {federatedRun.peerNetwork}</strong>
            <StatusBadge variant="pass">raw_trace: STRIPPED · 0 Leaks</StatusBadge>
            <span className="chip">Class: {federatedRun.failureClass}</span>
            <span className="chip">Entry: {federatedRun.entryNode}</span>
            <span className="chip">BYOK Sent: NO</span>
          </div>
          <div className="metric-row">
            {federatedRun.steps.map((st, idx) => (
              <span key={idx} className="metric-chip">
                #{idx + 1} {st.node}: <strong>{st.action}</strong>
              </span>
            ))}
          </div>
          <div className="two-col-grid">
            <div>
              <p className="field-label">Client Remediation Patch</p>
              <CodeBlock code={federatedRun.clientPatchSnippet} compact />
            </div>
            <div>
              <p className="field-label">Server / Guardrail Patch</p>
              <CodeBlock code={federatedRun.serverPatchSnippet} compact />
            </div>
          </div>
          <p className="field-label">OWASP Security &amp; Telemetry Hygiene Checklist</p>
          <ul className="list-compact">
            {federatedRun.owaspChecklist.map((item, idx) => (
              <li key={idx}>{item}</li>
            ))}
          </ul>
        </div>
      )}

      {peerReport && (
        <div className="peer-result">
          <div className="peer-summary">
            <strong>A2A Card: {peerReport.agentName}</strong>
            <StatusBadge variant={peerReport.compatible ? 'pass' : 'warn'}>
              Score: {peerReport.score}/100 · {peerReport.compatible ? 'A2A COMPATIBLE' : 'WARNINGS'}
            </StatusBadge>
            <span className="chip">Protocol: {peerReport.protocolVersion}</span>
            <span className="chip">Skills: {peerReport.skillCount}</span>
            <span className="chip">Streaming: {peerReport.supportsStreaming ? 'Yes' : 'No'}</span>
            <span className="chip">BYOK: {peerReport.supportsByok ? 'Yes' : 'No'}</span>
          </div>
          {peerReport.skills.length > 0 && (
            <div className="metric-row">
              {peerReport.skills.map((sk) => (
                <span key={sk.id} className="metric-chip">
                  {sk.id} — <strong>{sk.name}</strong>
                </span>
              ))}
            </div>
          )}
          {peerReport.warnings.length > 0 && (
            <p className="muted">Warnings: {peerReport.warnings.join(' | ')}</p>
          )}
        </div>
      )}
    </Panel>
  );
});
