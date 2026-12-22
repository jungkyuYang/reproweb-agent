import { memo, useMemo, useState } from 'react';
import type { FederatedPeerRunResult, PeerCompositionResult } from '../../entities/repro-trace/peer-composer.ts';
import type { TimelineStep } from '../../entities/repro-trace/trace-schema.ts';
import type { AgentRunResult } from '../../features/agent-runtime/agent-runner.ts';

interface NetworkTopologyGraphProps {
  liveSteps: TimelineStep[];
  result: AgentRunResult | null;
  peerComposed: PeerCompositionResult | null;
  federatedRun: FederatedPeerRunResult | null;
}

type NodeId =
  | 'repro_front_man'
  | 'causal_privacy_analyzer'
  | 'playwright_spec_builder'
  | 'conformance_gatekeeper'
  | 'federated_peer';

interface NodeMeta {
  id: NodeId;
  title: string;
  role: string;
  reads: string;
  writes: string;
  securityNote: string;
}

const NODE_DETAILS: Record<NodeId, NodeMeta> = {
  repro_front_man: {
    id: 'repro_front_man',
    title: 'repro_front_man',
    role: 'Declarative WWAW 0.3 Coordinator',
    reads: 'Orchestrates acyclic tools[] DAG (max_steps: 8, max_depth: 3)',
    writes: 'Delegates strictly in declared graph order',
    securityNote: 'Locks raw_trace inside local browser SlyDataVault before any reasoning.',
  },
  causal_privacy_analyzer: {
    id: 'causal_privacy_analyzer',
    title: 'causal_privacy_analyzer',
    role: 'Local Privacy Redactor & 2.5s Causal Engine',
    reads: 'sly_data.raw_trace (ONLY node granted raw_trace access)',
    writes: 'sly_data.masked_trace, sly_data.causal_summary',
    securityNote: 'Applies 11 secret/PII redaction rules locally; zero unmasked bytes leave browser.',
  },
  playwright_spec_builder: {
    id: 'playwright_spec_builder',
    title: 'playwright_spec_builder',
    role: 'Playwright .spec.ts Synthesizer (Sandbox / BYOK)',
    reads: 'sly_data.causal_summary ONLY (raw_trace DENIED by allow policy)',
    writes: 'sly_data.spec_code',
    securityNote: 'Verified SlyDataVault policy block prevents accidental secret exfiltration to LLM.',
  },
  conformance_gatekeeper: {
    id: 'conformance_gatekeeper',
    title: 'conformance_gatekeeper',
    role: 'Adversarial Verifier & SHA-256 Audit Sealer',
    reads: 'sly_data.spec_code, sly_data.causal_summary',
    writes: 'sly_data.gate_report + SHA-256 Audit Seal',
    securityNote: 'Rejects any secret leak, invalid URL glob, or missing race assertion; seals PASS runs.',
  },
  federated_peer: {
    id: 'federated_peer',
    title: 'Federated WWAW 0.3 Peer',
    role: 'Consent-Gated Composed Remote Network',
    reads: 'Sanitized causal summary ONLY after explicit visitor consent',
    writes: 'Local browser composition (credentials: "omit")',
    securityNote: 'Caller BYOK API key = NOT sent · Caller sly_data = NOT sent · Prompt-injection scanned.',
  },
};

function getNodeStatus(
  id: NodeId,
  liveSteps: TimelineStep[],
  result: AgentRunResult | null,
  peerComposed: PeerCompositionResult | null
): 'idle' | 'pass' | 'fail' | 'active' {
  if (id === 'federated_peer') {
    return peerComposed ? (peerComposed.graphValidation.valid ? 'pass' : 'fail') : 'idle';
  }
  const matching = liveSteps.filter(
    (st) => st.agent === id || (id === 'repro_front_man' && st.agent === 'repro_front_man')
  );
  if (matching.length === 0) return 'idle';
  const last = matching[matching.length - 1];
  if (!last) return 'idle';
  if (last.status === 'fail') return 'fail';
  if (last.status === 'pass') return 'pass';
  if (result && result.auditRun.verdict === 'APPROVED_CHECKPOINT') return 'pass';
  return 'active';
}

function statusStroke(status: 'idle' | 'pass' | 'fail' | 'active', selected: boolean): string {
  if (selected) return '#38bdf8';
  if (status === 'pass') return '#22c55e';
  if (status === 'fail') return '#ef4444';
  if (status === 'active') return '#f59e0b';
  return '#334155';
}

function statusBadgeText(status: 'idle' | 'pass' | 'fail' | 'active'): string {
  if (status === 'pass') return 'PASS';
  if (status === 'fail') return 'BLOCKED';
  if (status === 'active') return 'ACTIVE';
  return 'READY';
}

export const NetworkTopologyGraph = memo(function NetworkTopologyGraph({
  liveSteps,
  result,
  peerComposed,
  federatedRun,
}: NetworkTopologyGraphProps) {
  const [selectedNode, setSelectedNode] = useState<NodeId>('causal_privacy_analyzer');

  const { stFront, stAnalyzer, stBuilder, stGate, stPeer } = useMemo(
    () => ({
      stFront: getNodeStatus('repro_front_man', liveSteps, result, peerComposed),
      stAnalyzer: getNodeStatus('causal_privacy_analyzer', liveSteps, result, peerComposed),
      stBuilder: getNodeStatus('playwright_spec_builder', liveSteps, result, peerComposed),
      stGate: getNodeStatus('conformance_gatekeeper', liveSteps, result, peerComposed),
      stPeer: getNodeStatus('federated_peer', liveSteps, result, peerComposed),
    }),
    [liveSteps, result, peerComposed]
  );

  const deniedRawTrace = Boolean(
    result?.auditRun.slyDataEvents?.some(
      (ev) => ev.agent === 'playwright_spec_builder' && ev.key === 'raw_trace' && ev.action === 'blocked'
    )
  );
  const redactionCount = result?.auditRun.totalRedactions ?? null;
  const activeMeta = NODE_DETAILS[selectedNode];

  const handleNodeKey = (id: NodeId) => (e: React.KeyboardEvent<SVGGElement>) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      setSelectedNode(id);
    }
  };

  return (
    <div className="topology-box" aria-label="Interactive WWAW MVP 0.3 Agent Network Topology">
      <div className="topology-head">
        <strong>Live WWAW 0.3 Network Topology &amp; sly_data Vault Boundary</strong>
        <span className="muted">Click or press Enter on any node to inspect policy</span>
      </div>

      <div className="topology-scroll">
        <svg
          className="topology-svg"
          viewBox="0 0 760 286"
          role="group"
          aria-label="Interactive WWAW 0.3 agent graph showing local sly_data vault isolation, denied raw_trace boundary, and optional federated peer composition"
        >
        <defs>
          <marker id="arrow-cyan" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#38bdf8" />
          </marker>
          <marker id="arrow-green" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#22c55e" />
          </marker>
          <marker id="arrow-amber" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#f59e0b" />
          </marker>
          <marker id="arrow-red" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#ef4444" />
          </marker>
        </defs>

        {/* Browser Local sly_data Vault Boundary */}
        <rect
          x="12"
          y="14"
          width="220"
          height="258"
          rx="12"
          fill="rgba(245, 158, 11, 0.06)"
          stroke="#f59e0b"
          strokeWidth="1.5"
          strokeDasharray="6 4"
        />
        <text x="24" y="34" fill="#fcd34d" fontSize="11" fontWeight="700">
          LOCAL sly_data VAULT (BROWSER)
        </text>
        <text x="24" y="49" fill="#93a4bd" fontSize="9.5">
          raw_trace &amp; secrets NEVER leave origin
        </text>

        {/* Vault raw_trace pill */}
        <rect x="26" y="64" width="192" height="44" rx="8" fill="#18120a" stroke="#b45309" strokeWidth="1.2" />
        <text x="36" y="82" fill="#fde68a" fontSize="11" fontWeight="700">
          sly_data.raw_trace
        </text>
        <text x="36" y="98" fill="#cbd5e1" fontSize="9.5">
          {redactionCount !== null ? `${redactionCount} secrets redacted locally` : 'Bearer · JWT · API keys · PII'}
        </text>

        {/* Allowed Vault -> Analyzer edge */}
        <line x1="122" y1="108" x2="122" y2="146" stroke="#f59e0b" strokeWidth="1.8" markerEnd="url(#arrow-amber)" />
        <text x="129" y="131" fill="#fcd34d" fontSize="9" fontWeight="600">
          ALLOW read
        </text>

        {/* Node 2: causal_privacy_analyzer (inside Vault boundary!) */}
        <g
          className="topo-node"
          role="button"
          tabIndex={0}
          aria-pressed={selectedNode === 'causal_privacy_analyzer'}
          aria-label="Inspect causal_privacy_analyzer security policy"
          onClick={() => setSelectedNode('causal_privacy_analyzer')}
          onKeyDown={handleNodeKey('causal_privacy_analyzer')}
          style={{ cursor: 'pointer' }}
        >
          <rect
            x="24"
            y="148"
            width="196"
            height="108"
            rx="10"
            fill="#121c2e"
            stroke={statusStroke(stAnalyzer, selectedNode === 'causal_privacy_analyzer')}
            strokeWidth={selectedNode === 'causal_privacy_analyzer' ? 2.4 : 1.5}
          />
          <text x="34" y="168" fill="#e6edf7" fontSize="11" fontWeight="700">
            causal_privacy_analyzer
          </text>
          <text x="34" y="185" fill="#93a4bd" fontSize="9.5">
            11-Rule Local Secret Redactor
          </text>
          <text x="34" y="200" fill="#93a4bd" fontSize="9.5">
            2.5s Causal Failure Chain
          </text>
          <rect x="34" y="216" width="60" height="20" rx="5" fill="#0b1120" stroke={statusStroke(stAnalyzer, false)} />
          <text x="45" y="230" fill="#e6edf7" fontSize="9.5" fontWeight="700">
            {statusBadgeText(stAnalyzer)}
          </text>
          <text x="104" y="230" fill="#86efac" fontSize="9.5" fontWeight="600">
            writes masked
          </text>
        </g>

        {/* DENIED red dashed edge from raw_trace -> playwright_spec_builder */}
        <path
          d="M 218 86 C 310 86, 360 118, 434 148"
          fill="none"
          stroke="#ef4444"
          strokeWidth="1.6"
          strokeDasharray="5 4"
          markerEnd="url(#arrow-red)"
        />
        <rect x="278" y="88" width="128" height="22" rx="5" fill="#2a0f14" stroke="#ef4444" strokeWidth="1" />
        <text x="286" y="102" fill="#fca5a5" fontSize="9.2" fontWeight="700">
          {deniedRawTrace ? '✕ raw_trace DENIED ✓' : '✕ raw_trace BLOCKED'}
        </text>

        {/* Node 1: repro_front_man */}
        <g
          className="topo-node"
          role="button"
          tabIndex={0}
          aria-pressed={selectedNode === 'repro_front_man'}
          aria-label="Inspect repro_front_man security policy"
          onClick={() => setSelectedNode('repro_front_man')}
          onKeyDown={handleNodeKey('repro_front_man')}
          style={{ cursor: 'pointer' }}
        >
          <rect
            x="276"
            y="16"
            width="210"
            height="58"
            rx="10"
            fill="#121c2e"
            stroke={statusStroke(stFront, selectedNode === 'repro_front_man')}
            strokeWidth={selectedNode === 'repro_front_man' ? 2.4 : 1.5}
          />
          <text x="288" y="36" fill="#38bdf8" fontSize="11.5" fontWeight="700">
            repro_front_man
          </text>
          <text x="288" y="52" fill="#93a4bd" fontSize="9.5">
            WWAW 0.3 Coordinator · DAG Router
          </text>
          <text x="436" y="36" fill="#86efac" fontSize="9.5" fontWeight="700">
            {statusBadgeText(stFront)}
          </text>
        </g>

        {/* Masked flow: analyzer -> playwright_spec_builder */}
        <line x1="220" y1="202" x2="294" y2="202" stroke="#22c55e" strokeWidth="2" markerEnd="url(#arrow-green)" />
        <text x="225" y="194" fill="#86efac" fontSize="9" fontWeight="700">
          masked only
        </text>

        {/* Node 3: playwright_spec_builder */}
        <g
          className="topo-node"
          role="button"
          tabIndex={0}
          aria-pressed={selectedNode === 'playwright_spec_builder'}
          aria-label="Inspect playwright_spec_builder security policy"
          onClick={() => setSelectedNode('playwright_spec_builder')}
          onKeyDown={handleNodeKey('playwright_spec_builder')}
          style={{ cursor: 'pointer' }}
        >
          <rect
            x="296"
            y="148"
            width="206"
            height="108"
            rx="10"
            fill="#121c2e"
            stroke={statusStroke(stBuilder, selectedNode === 'playwright_spec_builder')}
            strokeWidth={selectedNode === 'playwright_spec_builder' ? 2.4 : 1.5}
          />
          <text x="308" y="168" fill="#e6edf7" fontSize="11" fontWeight="700">
            playwright_spec_builder
          </text>
          <text x="308" y="185" fill="#93a4bd" fontSize="9.5">
            Sandbox / BYOK Synthesizer
          </text>
          <text x="308" y="200" fill="#93a4bd" fontSize="9.5">
            getByTestId · pageerror · route()
          </text>
          <rect x="308" y="216" width="60" height="20" rx="5" fill="#0b1120" stroke={statusStroke(stBuilder, false)} />
          <text x="319" y="230" fill="#e6edf7" fontSize="9.5" fontWeight="700">
            {statusBadgeText(stBuilder)}
          </text>
          <text x="378" y="230" fill="#38bdf8" fontSize="9.2" fontWeight="600">
            writes .spec.ts
          </text>
        </g>

        {/* Spec flow: builder -> gatekeeper */}
        <line x1="502" y1="202" x2="546" y2="202" stroke="#38bdf8" strokeWidth="2" markerEnd="url(#arrow-cyan)" />

        {/* Node 4: conformance_gatekeeper */}
        <g
          className="topo-node"
          role="button"
          tabIndex={0}
          aria-pressed={selectedNode === 'conformance_gatekeeper'}
          aria-label="Inspect conformance_gatekeeper security policy"
          onClick={() => setSelectedNode('conformance_gatekeeper')}
          onKeyDown={handleNodeKey('conformance_gatekeeper')}
          style={{ cursor: 'pointer' }}
        >
          <rect
            x="548"
            y="148"
            width="200"
            height="108"
            rx="10"
            fill="#121c2e"
            stroke={statusStroke(stGate, selectedNode === 'conformance_gatekeeper')}
            strokeWidth={selectedNode === 'conformance_gatekeeper' ? 2.4 : 1.5}
          />
          <text x="560" y="168" fill="#e6edf7" fontSize="11" fontWeight="700">
            conformance_gatekeeper
          </text>
          <text x="560" y="185" fill="#93a4bd" fontSize="9.5">
            Zero-Leak + Assertion Audit
          </text>
          <text x="560" y="200" fill="#93a4bd" fontSize="9.5">
            SHA-256 Cryptographic Seal
          </text>
          <rect x="560" y="216" width="64" height="20" rx="5" fill="#0b1120" stroke={statusStroke(stGate, false)} />
          <text x="571" y="230" fill="#e6edf7" fontSize="9.5" fontWeight="700">
            {statusBadgeText(stGate)}
          </text>
          <text x="634" y="230" fill="#86efac" fontSize="9.2" fontWeight="600">
            {result?.auditRun.auditSealSha256 ? 'SEALED ✓' : 'SHA-256'}
          </text>
        </g>

        {/* Cross-network dashed edge: front_man -> federated peer */}
        <line
          x1="486"
          y1="45"
          x2="546"
          y2="45"
          stroke={peerComposed ? '#38bdf8' : '#475569'}
          strokeWidth="1.8"
          strokeDasharray="5 3"
          markerEnd="url(#arrow-cyan)"
        />

        {/* Node 5: Dynamic Federated Peer */}
        <g
          className="topo-node"
          role="button"
          tabIndex={0}
          aria-pressed={selectedNode === 'federated_peer'}
          aria-label="Inspect federated peer security policy"
          onClick={() => setSelectedNode('federated_peer')}
          onKeyDown={handleNodeKey('federated_peer')}
          style={{ cursor: 'pointer' }}
        >
          <rect
            x="548"
            y="16"
            width="200"
            height="92"
            rx="10"
            fill={peerComposed ? '#0f2238' : '#0f1523'}
            stroke={statusStroke(stPeer, selectedNode === 'federated_peer')}
            strokeWidth={selectedNode === 'federated_peer' ? 2.4 : 1.5}
            strokeDasharray={peerComposed ? undefined : '5 4'}
          />
          <text x="560" y="36" fill={peerComposed ? '#7dd3fc' : '#cbd5e1'} fontSize="11" fontWeight="700">
            {peerComposed ? `Peer: ${peerComposed.networkName}` : 'Federated WWAW Peer'}
          </text>
          <text x="560" y="52" fill="#93a4bd" fontSize="9.3">
            {peerComposed
              ? `Entry: ${peerComposed.frontMan} (${peerComposed.nodeNames.length} nodes)`
              : 'Compose in Panel 4 to attach'}
          </text>
          <text x="560" y="68" fill={peerComposed ? '#86efac' : '#94a3b8'} fontSize="9.2" fontWeight="600">
            {peerComposed ? 'Consent ✓ · BYOK=NO · sly=NO' : 'Consent-Gated · Injection Scanned'}
          </text>
          <rect x="560" y="78" width="112" height="20" rx="5" fill="#0b1120" stroke={statusStroke(stPeer, false)} />
          <text x="569" y="92" fill="#e6edf7" fontSize="9.2" fontWeight="700">
            {federatedRun ? 'EXECUTED ✓' : peerComposed ? 'COMPOSED ✓' : 'DETACHED'}
          </text>
        </g>
        </svg>
      </div>

      <div className="topology-inspector" role="region" aria-label="Selected Agent Node Contract">
        <div className="topology-inspector-head">
          <strong>{activeMeta.title}</strong>
          <span className="chip">{activeMeta.role}</span>
        </div>
        <div className="metric-row" style={{ marginTop: '4px' }}>
          <span className="metric-chip">
            Reads: <strong>{activeMeta.reads}</strong>
          </span>
          <span className="metric-chip">
            Writes: <strong>{activeMeta.writes}</strong>
          </span>
        </div>
        <p className="muted" style={{ margin: '6px 0 0' }}>
          {activeMeta.securityNote}
        </p>
      </div>
    </div>
  );
});
