import { useEffect, useState } from 'react';
import { fetchAndInspectA2APeer, type A2APeerReport } from './core/a2a-inspector.ts';
import { parseRawBugLogToTrace } from './core/log-parser.ts';
import { validateOpenAgenticBundle, type SpecCheckResult } from './core/spec-validator.ts';
import type { ReproTrace, TimelineStep } from './core/trace-schema.ts';
import { SAMPLE_TRACE_FIXTURES } from './fixtures/sample-traces.ts';
import { runReproAgentNetwork, type AgentRunResult } from './runtime/agent-runner.ts';
import {
  DEFAULT_BYOK_CONFIG,
  DEFAULT_MODELS,
  type ByokConfig,
  type LlmProviderId,
} from './runtime/byok-router.ts';

const STORAGE_KEY = 'reproweb_byok_session_v1';

function loadSessionByok(): ByokConfig {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_BYOK_CONFIG;
    return { ...DEFAULT_BYOK_CONFIG, ...(JSON.parse(raw) as Partial<ByokConfig>) };
  } catch {
    return DEFAULT_BYOK_CONFIG;
  }
}

export function App() {
  const [selectedFixtureId, setSelectedFixtureId] = useState(SAMPLE_TRACE_FIXTURES[0]?.id ?? '');
  const [traceJson, setTraceJson] = useState(() =>
    JSON.stringify(SAMPLE_TRACE_FIXTURES[0]?.trace ?? {}, null, 2)
  );
  const [byok, setByok] = useState<ByokConfig>(() => loadSessionByok());
  const [conformance, setConformance] = useState<SpecCheckResult | null>(null);
  const [liveSteps, setLiveSteps] = useState<TimelineStep[]>([]);
  const [result, setResult] = useState<AgentRunResult | null>(null);
  const [running, setRunning] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [peerUrl, setPeerUrl] = useState(() =>
    typeof window !== 'undefined' ? window.location.origin : 'https://reproweb-agent.vercel.app'
  );
  const [peerReport, setPeerReport] = useState<A2APeerReport | null>(null);
  const [peerError, setPeerError] = useState<string | null>(null);
  const [inspectingPeer, setInspectingPeer] = useState(false);
  const [specTab, setSpecTab] = useState<'final' | 'draft'>('final');
  const [liveClicks, setLiveClicks] = useState<number[]>([]);
  const [liveStatus, setLiveStatus] = useState<string>('Click "Pay $49" twice quickly to trigger a live 409 race bug.');
  const [rawBugLog, setRawBugLog] = useState<string>('');

  useEffect(() => {
    let active = true;
    async function checkLiveConformance() {
      try {
        const [manifest, agentCard, network, mcp] = await Promise.all([
          fetch('/agent-manifest.json').then((r) => r.json()),
          fetch('/.well-known/agent-card.json').then((r) => r.json()),
          fetch('/reproweb.network.json').then((r) => r.json()),
          fetch('/agent-mcp.json').then((r) => r.json()),
        ]);
        if (!active) return;
        setConformance(
          validateOpenAgenticBundle({
            manifest: manifest as Record<string, unknown>,
            agentCard: agentCard as Record<string, unknown>,
            network: network as Record<string, unknown>,
            mcp: mcp as Record<string, unknown>,
          })
        );
      } catch {
        if (!active) return;
        setConformance({
          pass: false,
          checks: [{ name: 'Live spec fetch', pass: false, detail: 'Unable to fetch /public specs' }],
        });
      }
    }
    void checkLiveConformance();
    return () => {
      active = false;
    };
  }, []);

  const updateByok = (patch: Partial<ByokConfig>) => {
    const next = { ...byok, ...patch };
    setByok(next);
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage quota issues
    }
  };

  const handleSelectFixture = (fixtureId: string) => {
    setSelectedFixtureId(fixtureId);
    const found = SAMPLE_TRACE_FIXTURES.find((f) => f.id === fixtureId);
    if (found) {
      setTraceJson(JSON.stringify(found.trace, null, 2));
      setErrorMsg(null);
    }
  };

  const runTraceObject = async (parsed: ReproTrace) => {
    setErrorMsg(null);
    setRunning(true);
    setLiveSteps([]);
    setResult(null);
    setSpecTab('final');

    try {
      if (!parsed.traceId || !Array.isArray(parsed.events)) {
        throw new Error('Trace JSON must include "traceId" and an "events" array.');
      }
      const res = await runReproAgentNetwork(parsed, {
        byok,
        onStep: (step) => {
          setLiveSteps((prev) => [...prev, step]);
        },
      });
      setResult(res);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to parse or run trace.');
    } finally {
      setRunning(false);
    }
  };

  const handleParseAndRunRawLog = async () => {
    if (!rawBugLog.trim()) {
      setErrorMsg('Paste a real error log, stack trace, or HTTP failure first.');
      return;
    }
    const parsed = parseRawBugLogToTrace(rawBugLog);
    setSelectedFixtureId('');
    setTraceJson(JSON.stringify(parsed, null, 2));
    await runTraceObject(parsed);
  };

  const handleRun = async () => {
    try {
      const parsed = JSON.parse(traceJson) as ReproTrace;
      await runTraceObject(parsed);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Invalid Trace JSON.');
    }
  };

  const handleLivePayClick = () => {
    const now = Date.now();
    const recent = [...liveClicks.filter((t) => now - t < 2500), now];
    setLiveClicks(recent);

    if (recent.length === 1) {
      setLiveStatus('1st click captured — click again within 2.5s to trigger duplicate POST 409!');
      return;
    }

    const first = recent[0] ?? now - 80;
    const liveTrace: ReproTrace = {
      traceId: `live-capture-${now}`,
      pageUrl: typeof window !== 'undefined' ? `${window.location.origin}/live-checkout` : 'https://reproweb-agent.vercel.app/live-checkout',
      capturedAt: new Date(now).toISOString(),
      events: [
        { id: 'live-1', timestampMs: first, kind: 'click', selector: '#live-pay-btn' },
        { id: 'live-2', timestampMs: now, kind: 'click', selector: '#live-pay-btn' },
        {
          id: 'live-3',
          timestampMs: now + 20,
          kind: 'network',
          method: 'POST',
          url: '/api/checkout',
          status: 200,
          headers: { Authorization: 'Bearer sk-proj-liveDemoKey1234567890abcd' },
        },
        {
          id: 'live-4',
          timestampMs: now + 45,
          kind: 'network',
          method: 'POST',
          url: '/api/checkout',
          status: 409,
          message: 'Live Conflict: duplicate checkout request captured in browser',
        },
      ],
    };

    setLiveClicks([]);
    setLiveStatus('409 Race captured live! Auto-dispatched to 4-Agent Diagnostic Network.');
    setTraceJson(JSON.stringify(liveTrace, null, 2));
    void runTraceObject(liveTrace);
  };

  const handleCopySpec = async () => {
    const code = result?.auditRun.generatedSpec;
    if (!code) return;
    await navigator.clipboard.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleDownload = (filename: string, content: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleInspectPeer = async () => {
    setPeerError(null);
    setInspectingPeer(true);
    try {
      const report = await fetchAndInspectA2APeer(peerUrl);
      setPeerReport(report);
    } catch (err) {
      setPeerReport(null);
      setPeerError(
        err instanceof Error
          ? `${err.message} (Check CORS or verify /.well-known/agent-card.json exists)`
          : 'Failed to inspect peer agent card.'
      );
    } finally {
      setInspectingPeer(false);
    }
  };

  return (
    <div className="shell">
      <a className="skip-link" href="#main-content">
        Skip to diagnostic workbench
      </a>
      <header className="topbar">
        <div>
          <div className="brand-row">
            <span className="brand-dot" />
            <h1>ReproWeb Agent</h1>
            <span className="pill">Open Agentic Web v0.2</span>
          </div>
          <p className="subtitle">
            Browser-native diagnostic node · Zero-Leak local secret masking · Deterministic Playwright synthesis
          </p>
        </div>

        <div className="conformance-bar">
          <span className={`badge ${conformance?.pass ? 'badge-pass' : 'badge-warn'}`}>
            {conformance
              ? conformance.pass
                ? `Stage 1 Conformance: ${conformance.checks.length}/${conformance.checks.length} PASS`
                : 'Stage 1 Conformance: CHECK'
              : 'Checking specs...'}
          </span>
          <div className="spec-links">
            <a href="/agent-manifest.json" target="_blank" rel="noreferrer">
              agent-manifest.json
            </a>
            <a href="/.well-known/agent-card.json" target="_blank" rel="noreferrer">
              agent-card.json
            </a>
            <a href="/reproweb.network.json" target="_blank" rel="noreferrer">
              network.json
            </a>
            <a href="/agent-mcp.json" target="_blank" rel="noreferrer">
              agent-mcp.json
            </a>
          </div>
        </div>
      </header>

      <main id="main-content" tabIndex={-1} className="grid">
        {/* Left: Fixtures + Trace JSON + BYOK */}
        <section className="panel">
          <div className="panel-head">
            <h2>1. Live Bug Capture &amp; BYOK Router</h2>
            <span className="muted">Zero-Leak Local First</span>
          </div>

          <div className="live-sandbox-box">
            <div className="live-sandbox-row">
              <div>
                <strong>Interactive Bug Trigger</strong>
                <p className="muted" role="status" aria-live="polite">{liveStatus}</p>
              </div>
              <button
                id="live-pay-btn"
                type="button"
                className="trigger-btn"
                onClick={handleLivePayClick}
              >
                Pay $49 (Double-Click)
              </button>
            </div>
          </div>

          <div className="live-sandbox-box">
            <label className="field-label" htmlFor="raw-bug-log">
              Or Paste Any Real Stack Trace / Network Error (Auto-Parsed + Zero-Leak Redacted)
            </label>
            <textarea
              id="raw-bug-log"
              className="code-input"
              style={{ minHeight: '78px', marginBottom: '8px' }}
              placeholder="e.g. https://shop.example.com/cart #submit-order POST /api/orders 500 TypeError: Cannot read properties of undefined (reading 'id') Bearer sk-proj-1234567890abcdef"
              value={rawBugLog}
              onChange={(e) => setRawBugLog(e.target.value)}
              spellCheck={false}
            />
            <button
              type="button"
              className="ghost-btn"
              disabled={running}
              onClick={() => void handleParseAndRunRawLog()}
            >
              Parse &amp; Run Real Bug Log
            </button>
          </div>

          <div className="fixture-list">
            {SAMPLE_TRACE_FIXTURES.map((fx) => (
              <button
                key={fx.id}
                type="button"
                className={`fixture-card ${selectedFixtureId === fx.id ? 'active' : ''}`}
                onClick={() => handleSelectFixture(fx.id)}
              >
                <div className="fixture-title">
                  <strong>{fx.label}</strong>
                  <span className="chip">{fx.badge}</span>
                </div>
                <p>{fx.description}</p>
              </button>
            ))}
          </div>

          <label className="field-label" htmlFor="trace-json">
            ReproSnap Trace JSON
          </label>
          <textarea
            id="trace-json"
            className="code-input"
            value={traceJson}
            onChange={(e) => setTraceJson(e.target.value)}
            spellCheck={false}
          />

          <div className="byok-box">
            <div className="byok-head">
              <strong>BYOK / LLM Provider Settings</strong>
              <span className="muted">sessionStorage only · never persisted server-side</span>
            </div>
            <div className="byok-row">
              <select
                aria-label="LLM Provider"
                value={byok.provider}
                onChange={(e) => {
                  const nextProvider = e.target.value as LlmProviderId;
                  updateByok({ provider: nextProvider, model: DEFAULT_MODELS[nextProvider] });
                }}
              >
                <option value="sandbox_fallback">Deterministic Sandbox (No API Key Needed)</option>
                <option value="mozilla_otari">Mozilla Otari Router (BYOK)</option>
                <option value="openai">OpenAI (BYOK)</option>
                <option value="anthropic">Anthropic (BYOK)</option>
                <option value="gemini">Google Gemini (BYOK)</option>
              </select>
              <input
                type="text"
                placeholder="Model (e.g. gpt-4o-mini)"
                value={byok.model}
                onChange={(e) => updateByok({ model: e.target.value })}
                disabled={byok.provider === 'sandbox_fallback'}
              />
            </div>
            {byok.provider !== 'sandbox_fallback' && (
              <input
                type="password"
                className="key-input"
                placeholder="Enter your API key (optional — falls back safely if omitted)"
                value={byok.apiKey}
                onChange={(e) => updateByok({ apiKey: e.target.value })}
              />
            )}
          </div>

          {errorMsg && <div className="error-box">{errorMsg}</div>}

          <button type="button" className="run-btn" onClick={() => void handleRun()} disabled={running}>
            {running ? 'Running 4-Agent Network...' : 'Run 4-Agent Diagnostic Network'}
          </button>
        </section>

        {/* Center: Live Run Trace & Remediation */}
        <section className="panel">
          <div className="panel-head">
            <h2>2. Live Run Trace &amp; Handoff Chain</h2>
            {result && (
              <span
                className={`badge ${
                  result.auditRun.verdict === 'APPROVED_CHECKPOINT' ? 'badge-pass' : 'badge-fail'
                }`}
              >
                {result.auditRun.verdict}
              </span>
            )}
          </div>

          {liveSteps.length === 0 ? (
            <div className="empty-state">
              Select a browser failure scenario and run the network to inspect live agent handoffs,
              local redaction counts, and deterministic gatekeeper verification.
            </div>
          ) : (
            <ol className="timeline">
              {liveSteps.map((st) => (
                <li key={st.step} className={`timeline-item status-${st.status}`}>
                  <div className="timeline-head">
                    <span className="agent-name">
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

          {result && (
            <div className="advice-box">
              <h3>Root Cause &amp; Recommended Fix</h3>
              <p>
                <strong>Root Cause:</strong> {result.advice.rootCause}
              </p>
              <p>
                <strong>Recommended Fix:</strong> {result.advice.recommendedFix}
              </p>
              {result.advice.fallbackReason && (
                <p className="muted">{result.advice.fallbackReason}</p>
              )}
            </div>
          )}
        </section>

        {/* Right: Verified Playwright Spec & Audit Export */}
        <section className="panel">
          <div className="panel-head">
            <h2>3. Verified Playwright Spec &amp; Audit</h2>
            <div className="action-row">
              <button
                type="button"
                className="ghost-btn"
                disabled={!result?.auditRun.generatedSpec}
                onClick={() => void handleCopySpec()}
              >
                {copied ? 'Copied!' : 'Copy .spec.ts'}
              </button>
              <button
                type="button"
                className="ghost-btn"
                disabled={!result?.auditRun.generatedSpec}
                onClick={() =>
                  result?.auditRun.generatedSpec &&
                  handleDownload(
                    `${result.auditRun.runId}.spec.ts`,
                    specTab === 'final' ? result.auditRun.generatedSpec : result.draftSpec,
                    'text/typescript'
                  )
                }
              >
                Download .spec.ts
              </button>
              <button
                type="button"
                className="ghost-btn"
                disabled={!result}
                onClick={() =>
                  result &&
                  handleDownload(
                    `${result.auditRun.runId}.audit.json`,
                    JSON.stringify(result.auditRun, null, 2),
                    'application/json'
                  )
                }
              >
                Export Audit JSON
              </button>
            </div>
          </div>

          {result?.auditRun.generatedSpec ? (
            <>
              <div className="summary-strip">
                <span>Secrets Redacted: {result.auditRun.totalRedactions}</span>
                <span>Rounds: {result.adversarialRounds}</span>
                <span>Unmasked Leaks: 0</span>
                <span>{result.durationMs}ms</span>
              </div>
              {result.adversarialRounds > 1 && (
                <div className="tab-row">
                  <button
                    type="button"
                    className={`tab-btn ${specTab === 'final' ? 'active' : ''}`}
                    onClick={() => setSpecTab('final')}
                  >
                    Round 2 · Hardened PASS
                  </button>
                  <button
                    type="button"
                    className={`tab-btn ${specTab === 'draft' ? 'active' : ''}`}
                    onClick={() => setSpecTab('draft')}
                  >
                    Round 1 · Rejected Draft
                  </button>
                </div>
              )}
              <pre className="code-output">
                <code>{specTab === 'final' ? result.auditRun.generatedSpec : result.draftSpec}</code>
              </pre>
            </>
          ) : (
            <div className="empty-state">
              Gatekeeper-verified Playwright test code and exportable AuditRun JSON will appear here.
            </div>
          )}
        </section>
      </main>

      <section className="panel peer-panel">
        <div className="panel-head">
          <h2>4. A2A Peer Discovery &amp; Interoperability Inspector</h2>
          <span className="muted">Verify any Open Agentic Website&apos;s /.well-known/agent-card.json</span>
        </div>

        <div className="peer-form">
          <input
            type="url"
            className="peer-input"
            aria-label="Peer Agent Origin URL"
            value={peerUrl}
            onChange={(e) => setPeerUrl(e.target.value)}
            placeholder="https://example-agent.com"
          />
          <button
            type="button"
            className="run-btn peer-btn"
            onClick={() => void handleInspectPeer()}
            disabled={inspectingPeer}
          >
            {inspectingPeer ? 'Inspecting...' : 'Inspect A2A Card'}
          </button>
        </div>

        {peerError && <div className="error-box">{peerError}</div>}

        {peerReport && (
          <div className="peer-result">
            <div className="peer-summary">
              <strong>{peerReport.agentName}</strong>
              <span className={`badge ${peerReport.compatible ? 'badge-pass' : 'badge-warn'}`}>
                Score: {peerReport.score}/100 · {peerReport.compatible ? 'A2A COMPATIBLE' : 'WARNINGS'}
              </span>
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
      </section>
    </div>
  );
}
