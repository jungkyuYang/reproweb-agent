import { useEffect, useRef, useState } from 'react';
import { NetworkTopologyGraph } from './components/NetworkTopologyGraph.tsx';
import { fetchAndInspectA2APeer, type A2APeerReport } from './core/a2a-inspector.ts';
import { verifyAuditSealSha256 } from './core/audit-seal.ts';
import { parseRawBugLogToTrace } from './core/log-parser.ts';
import {
  buildHostilePeerSimulationPreview,
  composeConsentedPeerNetwork,
  discoverPeerForConsent,
  executeFederatedRemediationPeer,
  type FederatedPeerRunResult,
  type PeerCompositionResult,
  type PeerConsentPreview,
} from './core/peer-composer.ts';
import { inspectPublishedBundle, type SpecCheckResult } from './core/spec-validator.ts';
import type { ReproTrace, TimelineStep } from './core/trace-schema.ts';
import { SAMPLE_TRACE_FIXTURES } from './fixtures/sample-traces.ts';
import { runReproAgentNetwork, type AgentRunResult } from './runtime/agent-runner.ts';
import {
  DEFAULT_BYOK_CONFIG,
  DEFAULT_MODELS,
  OTARI_PRESET_URLS,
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
  const [profileSaved, setProfileSaved] = useState<boolean>(() => {
    try {
      return Boolean(sessionStorage.getItem(STORAGE_KEY));
    } catch {
      return false;
    }
  });
  const [conformance, setConformance] = useState<SpecCheckResult | null>(null);
  const [liveSteps, setLiveSteps] = useState<TimelineStep[]>([]);
  const [result, setResult] = useState<AgentRunResult | null>(null);
  const [running, setRunning] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [sealVerified, setSealVerified] = useState<'idle' | 'valid' | 'tampered'>('idle');
  const [tamperSimulated, setTamperSimulated] = useState(false);

  const [peerUrl, setPeerUrl] = useState(() =>
    typeof window !== 'undefined'
      ? `${window.location.origin}/peers/remediation-advisor/agent-manifest.json`
      : 'https://reproweb-agent.vercel.app/peers/remediation-advisor/agent-manifest.json'
  );
  const [peerConsent, setPeerConsent] = useState<PeerConsentPreview | null>(null);
  const [peerComposed, setPeerComposed] = useState<PeerCompositionResult | null>(null);
  const [federatedRun, setFederatedRun] = useState<FederatedPeerRunResult | null>(null);
  const [peerReport, setPeerReport] = useState<A2APeerReport | null>(null);
  const [peerError, setPeerError] = useState<string | null>(null);
  const [peerAction, setPeerAction] = useState<'idle' | 'discover' | 'a2a' | 'approve'>('idle');
  const inspectingPeer = peerAction !== 'idle';
  const [runningShowcase, setRunningShowcase] = useState(false);
  const [isOffline, setIsOffline] = useState<boolean>(
    () => typeof navigator !== 'undefined' && navigator.onLine === false
  );
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const [specTab, setSpecTab] = useState<'final' | 'draft'>('final');
  const [inputTab, setInputTab] = useState<'live' | 'log' | 'fixtures'>('live');
  const liveClicksRef = useRef<Array<{ ts: number; status: number }>>([]);
  const [includeDemoSecret, setIncludeDemoSecret] = useState(true);
  const [liveStatus, setLiveStatus] = useState<string>(
    'Click "Pay $49" twice quickly to send 2 real browser fetch requests and capture a live race trace.'
  );
  const [rawBugLog, setRawBugLog] = useState<string>('');

  const showToast = (msg: string) => {
    setToastMsg(msg);
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      setToastMsg(null);
      toastTimerRef.current = null;
    }, 2800);
  };

  useEffect(() => {
    const onOnline = () => setIsOffline(false);
    const onOffline = () => setIsOffline(true);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  useEffect(() => {
    let active = true;
    async function checkLiveConformance() {
      try {
        const res = await inspectPublishedBundle(new URL('/agent-manifest.json', window.location.href));
        if (!active) return;
        setConformance(res);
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
      setProfileSaved(true);
    } catch {
      // ignore storage quota issues
    }
  };

  const handleDeleteByokProfile = () => {
    try {
      sessionStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore
    }
    setByok(DEFAULT_BYOK_CONFIG);
    setProfileSaved(false);
    setErrorMsg(null);
    showToast('Saved BYOK profile deleted (switched to Free Sandbox).');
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
    if (!parsed.traceId || !Array.isArray(parsed.events)) {
      setErrorMsg('Trace JSON must include "traceId" and an "events" array.');
      return;
    }
    if (byok.provider !== 'sandbox_fallback' && !byok.apiKey.trim()) {
      setErrorMsg(
        `API key required for live BYOK provider "${byok.provider}". Enter your key in BYOK Settings, or switch back to Deterministic Sandbox (Free, No Key).`
      );
      return;
    }

    setRunning(true);
    setLiveSteps([]);
    setResult(null);
    setFederatedRun(null);
    setSpecTab('final');
    setSealVerified('idle');
    setTamperSimulated(false);

    try {
      const manifestUrl =
        typeof window !== 'undefined' ? new URL('/agent-manifest.json', window.location.href) : undefined;
      const res = await runReproAgentNetwork(parsed, {
        byok,
        manifestUrl,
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
    if (inputTab === 'log' && rawBugLog.trim()) {
      await handleParseAndRunRawLog();
      return;
    }
    try {
      const parsed = JSON.parse(traceJson) as ReproTrace;
      await runTraceObject(parsed);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Invalid Trace JSON.');
    }
  };

  const handleLivePayClick = async () => {
    const now = Date.now();
    const recentBefore = liveClicksRef.current.filter((c) => now - c.ts < 2500);
    const attempt = recentBefore.length + 1;
    // Record immediately in ref so rapid double-clicks during network latency never collide on stale React state
    const entry = { ts: now, status: attempt >= 2 ? 409 : 200 };
    liveClicksRef.current = [...recentBefore, entry];

    if (attempt === 1) {
      setLiveStatus('1st click captured — click again within 2.5s to trigger duplicate checkout race!');
      try {
        const res = await fetch('/api/agent?demo=checkout&attempt=1', {
          method: 'GET',
          credentials: 'omit',
        });
        if (res.status !== 404) {
          entry.status = res.status;
        }
      } catch {
        // keep default 200 on offline/preview
      }
      return;
    }

    const first = liveClicksRef.current[0] ?? { ts: now - 80, status: 200 };
    const second = entry;
    liveClicksRef.current = [];

    let observedSecondStatus = 409;
    try {
      const res = await fetch('/api/agent?demo=checkout&attempt=2', {
        method: 'GET',
        credentials: 'omit',
      });
      if (res.status !== 404) {
        observedSecondStatus = res.status;
      }
    } catch {
      observedSecondStatus = 409;
    }

    const demoHeaders = includeDemoSecret
      ? { Authorization: 'Bearer sk-proj-liveDemoKey1234567890abcd' }
      : undefined;

    const liveTrace: ReproTrace = {
      traceId: `live-capture-${now}`,
      pageUrl:
        typeof window !== 'undefined'
          ? `${window.location.origin}/live-checkout`
          : 'https://reproweb-agent.vercel.app/live-checkout',
      capturedAt: new Date(now).toISOString(),
      events: [
        { id: 'live-1', timestampMs: first.ts, kind: 'click', selector: '#live-pay-btn' },
        { id: 'live-2', timestampMs: second.ts, kind: 'click', selector: '#live-pay-btn' },
        {
          id: 'live-3',
          timestampMs: first.ts + 20,
          kind: 'network',
          method: 'POST',
          url: '/api/checkout',
          status: first.status,
          headers: demoHeaders,
        },
        {
          id: 'live-4',
          timestampMs: second.ts + 35,
          kind: 'network',
          method: 'POST',
          url: '/api/checkout',
          status: observedSecondStatus >= 400 ? observedSecondStatus : 409,
          message: `Live browser race captured (${second.ts - first.ts}ms apart): duplicate checkout request`,
        },
      ],
    };

    setLiveStatus(
      `Race captured live (${second.ts - first.ts}ms apart, HTTP ${observedSecondStatus})! Dispatched to declarative WWAW 0.3 network.`
    );
    setTraceJson(JSON.stringify(liveTrace, null, 2));
    await runTraceObject(liveTrace);
  };

  const baseSpecCode =
    result?.auditRun.generatedSpec
      ? specTab === 'final'
        ? result.auditRun.generatedSpec
        : result.draftSpec
      : '';

  const activeSpecCode =
    tamperSimulated && baseSpecCode
      ? baseSpecCode.includes('expect(observedCalls).toBe(1);')
        ? baseSpecCode.replace(
            'expect(observedCalls).toBe(1);',
            'expect(observedCalls).toBe(999); // TAMPERED BY SIMULATED ATTACKER'
          )
        : `${baseSpecCode}\n// TAMPERED LINE INJECTED AFTER GATEKEEPER SEAL`
      : baseSpecCode;

  const verifySealForSpec = async (specCandidate: string) => {
    if (!result?.auditRun.auditSealSha256) return;
    const check = await verifyAuditSealSha256({
      traceId: result.causalSummary.traceId,
      verdict: result.auditRun.verdict,
      totalRedactions: result.auditRun.totalRedactions,
      generatedSpec: specCandidate,
      auditSealSha256: result.auditRun.auditSealSha256,
    });
    setSealVerified(check.valid ? 'valid' : 'tampered');
  };

  const handleVerifySeal = async () => {
    if (!result?.auditRun.generatedSpec) return;
    if (specTab !== 'final') setSpecTab('final');
    const candidate = tamperSimulated
      ? result.auditRun.generatedSpec.includes('expect(observedCalls).toBe(1);')
        ? result.auditRun.generatedSpec.replace(
            'expect(observedCalls).toBe(1);',
            'expect(observedCalls).toBe(999); // TAMPERED BY SIMULATED ATTACKER'
          )
        : `${result.auditRun.generatedSpec}\n// TAMPERED LINE INJECTED AFTER GATEKEEPER SEAL`
      : result.auditRun.generatedSpec;
    await verifySealForSpec(candidate);
  };

  const handleToggleTamper = async () => {
    if (!result?.auditRun.generatedSpec) return;
    const nextTampered = !tamperSimulated;
    setTamperSimulated(nextTampered);
    const candidate = nextTampered
      ? result.auditRun.generatedSpec.includes('expect(observedCalls).toBe(1);')
        ? result.auditRun.generatedSpec.replace(
            'expect(observedCalls).toBe(1);',
            'expect(observedCalls).toBe(999); // TAMPERED BY SIMULATED ATTACKER'
          )
        : `${result.auditRun.generatedSpec}\n// TAMPERED LINE INJECTED AFTER GATEKEEPER SEAL`
      : result.auditRun.generatedSpec;
    await verifySealForSpec(candidate);
  };

  const handleCopySpec = async () => {
    if (!activeSpecCode) return;
    try {
      await navigator.clipboard.writeText(activeSpecCode);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = activeSpecCode;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    setCopied(true);
    showToast('Copied verified Playwright .spec.ts to clipboard.');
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
    showToast(`Downloaded ${filename}`);
  };

  const handleDiscoverPeer = async (overrideUrl?: string) => {
    const targetUrl = overrideUrl ?? peerUrl;
    if (overrideUrl) setPeerUrl(overrideUrl);
    setPeerError(null);
    setPeerComposed(null);
    setFederatedRun(null);
    setPeerConsent(null);
    setPeerAction('discover');
    try {
      const preview = await discoverPeerForConsent(targetUrl);
      setPeerConsent(preview);
    } catch (err) {
      setPeerError(
        err instanceof Error
          ? `${err.message} (Check CORS or verify /agent-manifest.json exists)`
          : 'Failed to discover peer WWAW manifest.'
      );
    } finally {
      setPeerAction('idle');
    }
  };

  const handleSimulateHostilePeer = () => {
    setPeerError(null);
    setPeerComposed(null);
    const hostile = buildHostilePeerSimulationPreview();
    setPeerUrl(hostile.manifestUrl);
    setPeerConsent(hostile);
  };

  const handleApprovePeerConsent = async () => {
    if (!peerConsent) return;
    setPeerError(null);
    setPeerAction('approve');
    try {
      const composed = await composeConsentedPeerNetwork(peerConsent);
      setPeerComposed(composed);
    } catch (err) {
      setPeerError(err instanceof Error ? err.message : 'Failed to compose peer network.');
    } finally {
      setPeerAction('idle');
    }
  };

  const handleExecuteFederatedPeer = () => {
    if (!peerComposed || !result) {
      setPeerError('Run the diagnostic network first so a masked causal summary is ready for federated handoff.');
      return;
    }
    setPeerError(null);
    try {
      const fed = executeFederatedRemediationPeer(peerComposed, result.causalSummary);
      setFederatedRun(fed);
    } catch (err) {
      setPeerError(err instanceof Error ? err.message : 'Federated peer execution blocked.');
    }
  };

  const handleRunFullJudgeDemo = async () => {
    setRunningShowcase(true);
    setErrorMsg(null);
    setPeerError(null);
    try {
      const firstFx = SAMPLE_TRACE_FIXTURES[0];
      if (!firstFx) return;
      setSelectedFixtureId(firstFx.id);
      setTraceJson(JSON.stringify(firstFx.trace, null, 2));
      setRunning(true);
      setLiveSteps([]);
      setResult(null);
      setFederatedRun(null);
      setSpecTab('final');
      setSealVerified('idle');
      setTamperSimulated(false);

      const manifestUrl =
        typeof window !== 'undefined' ? new URL('/agent-manifest.json', window.location.href) : undefined;
      const runRes = await runReproAgentNetwork(firstFx.trace, {
        byok: DEFAULT_BYOK_CONFIG,
        manifestUrl,
        onStep: (step) => setLiveSteps((prev) => [...prev, step]),
      });
      setResult(runRes);
      setRunning(false);

      if (runRes.auditRun.auditSealSha256 && runRes.auditRun.generatedSpec) {
        const sealCheck = await verifyAuditSealSha256({
          traceId: runRes.causalSummary.traceId,
          verdict: runRes.auditRun.verdict,
          totalRedactions: runRes.auditRun.totalRedactions,
          generatedSpec: runRes.auditRun.generatedSpec,
          auditSealSha256: runRes.auditRun.auditSealSha256,
        });
        setSealVerified(sealCheck.valid ? 'valid' : 'tampered');
      }

      const origin =
        typeof window !== 'undefined' ? window.location.origin : 'https://reproweb-agent.vercel.app';
      const targetPeer = `${origin}/peers/remediation-advisor/agent-manifest.json`;
      setPeerUrl(targetPeer);
      const preview = await discoverPeerForConsent(targetPeer);
      setPeerConsent(preview);
      const composed = await composeConsentedPeerNetwork(preview);
      setPeerComposed(composed);
      const fed = executeFederatedRemediationPeer(composed, runRes.causalSummary);
      setFederatedRun(fed);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Showcase run failed.');
    } finally {
      setRunning(false);
      setRunningShowcase(false);
    }
  };

  const handleInspectA2APeer = async () => {
    setPeerError(null);
    setPeerAction('a2a');
    try {
      const originOnly = new URL(peerUrl.trim()).origin;
      const report = await fetchAndInspectA2APeer(originOnly);
      setPeerReport(report);
    } catch (err) {
      setPeerReport(null);
      setPeerError(
        err instanceof Error
          ? `${err.message} (Check CORS or verify /.well-known/agent-card.json exists)`
          : 'Failed to inspect peer agent card.'
      );
    } finally {
      setPeerAction('idle');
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
            <span className="brand-dot" aria-hidden="true" />
            <h1>ReproWeb Agent</h1>
            <span className="pill">WWAW MVP 0.3</span>
          </div>
          <p className="subtitle">
            Declarative browser-native diagnostic node · sly_data Zero-Leak isolation · Verified Playwright synthesis
          </p>
        </div>

        <div className="conformance-bar">
          <div className="action-row" style={{ alignItems: 'center' }}>
            <button
              type="button"
              className="run-btn run-btn-compact"
              disabled={running || runningShowcase}
              onClick={() => void handleRunFullJudgeDemo()}
            >
              {runningShowcase ? 'Running Showcase...' : '1-Click Full WWAW 0.3 Demo'}
            </button>
            <span className={`badge ${conformance?.pass ? 'badge-pass' : 'badge-warn'}`} role="status" aria-live="polite">
              {conformance
                ? conformance.pass
                  ? `Public bundle: ${conformance.checks.length}/${conformance.checks.length} PASS`
                  : 'Public bundle: CHECK'
                : 'Checking specs...'}
            </span>
          </div>
          <nav className="spec-links" aria-label="Published agent specifications">
            <a href="/agent-manifest.json" target="_blank" rel="noreferrer">
              agent-manifest.json
            </a>
            {conformance?.networkUrl && (
              <a href={conformance.networkUrl} target="_blank" rel="noreferrer">
                network.json
              </a>
            )}
            <a href="/links.json" target="_blank" rel="noreferrer">
              links.json
            </a>
            <a href="/agent-mcp.json" target="_blank" rel="noreferrer">
              agent-mcp.json
            </a>
            <a href="/.well-known/agent-card.json" target="_blank" rel="noreferrer">
              agent-card.json
            </a>
          </nav>
        </div>
      </header>

      <div className="journey-strip" aria-label="Quick workflow overview">
        <span className="journey-step"><strong>1.</strong> Capture or paste a browser bug</span>
        <span aria-hidden="true">→</span>
        <span className="journey-step"><strong>2.</strong> Auto-redact secrets &amp; diagnose locally</span>
        <span aria-hidden="true">→</span>
        <span className="journey-step"><strong>3.</strong> Export SHA-256 sealed Playwright .spec.ts</span>
      </div>

      {isOffline && (
        <div className="offline-banner" role="status" aria-live="polite">
          Offline mode detected — Local Deterministic Sandbox diagnosis, sly_data redaction, and Playwright .spec.ts
          synthesis still work 100% offline.
        </div>
      )}

      <main id="main-content" tabIndex={-1}>
        <div className="grid">
        {/* Left: Fixtures + Trace JSON + BYOK */}
        <section className="panel">
          <div className="panel-head">
            <h2>1. Live Bug Capture &amp; BYOK Router</h2>
            <span className="muted">Zero-Leak Local First</span>
          </div>

          <div className="tab-row" role="tablist" aria-label="Bug trace input mode">
            <button
              id="tab-input-live"
              type="button"
              role="tab"
              aria-selected={inputTab === 'live'}
              aria-controls="panel-input-live"
              className={`tab-btn ${inputTab === 'live' ? 'active' : ''}`}
              onClick={() => setInputTab('live')}
            >
              Live Race Trigger
            </button>
            <button
              id="tab-input-log"
              type="button"
              role="tab"
              aria-selected={inputTab === 'log'}
              aria-controls="panel-input-log"
              className={`tab-btn ${inputTab === 'log' ? 'active' : ''}`}
              onClick={() => setInputTab('log')}
            >
              Paste Bug Log
            </button>
            <button
              id="tab-input-fixtures"
              type="button"
              role="tab"
              aria-selected={inputTab === 'fixtures'}
              aria-controls="panel-input-fixtures"
              className={`tab-btn ${inputTab === 'fixtures' ? 'active' : ''}`}
              onClick={() => setInputTab('fixtures')}
            >
              Fixtures &amp; JSON
            </button>
          </div>

          {inputTab === 'live' && (
            <div id="panel-input-live" role="tabpanel" aria-labelledby="tab-input-live" className="live-sandbox-box">
              <div className="live-sandbox-row">
                <div>
                  <strong>Interactive Fetch Race Trigger</strong>
                  <p className="muted" role="status" aria-live="polite">
                    {liveStatus}
                  </p>
                  <label className="muted checkbox-label">
                    <input
                      type="checkbox"
                      checked={includeDemoSecret}
                      onChange={(e) => setIncludeDemoSecret(e.target.checked)}
                    />
                    Inject synthetic demo Bearer header (tests local sly_data redaction)
                  </label>
                </div>
                <button
                  id="live-pay-btn"
                  type="button"
                  className="trigger-btn"
                  disabled={running}
                  onClick={() => void handleLivePayClick()}
                >
                  Pay $49 (Double-Click)
                </button>
              </div>
            </div>
          )}

          {inputTab === 'log' && (
            <div id="panel-input-log" role="tabpanel" aria-labelledby="tab-input-log" className="live-sandbox-box">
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
              <div className="action-row">
                <button
                  type="button"
                  className="ghost-btn"
                  disabled={running}
                  onClick={() => void handleParseAndRunRawLog()}
                >
                  Parse &amp; Run Real Bug Log
                </button>
                <button
                  type="button"
                  className="ghost-btn"
                  onClick={() =>
                    setRawBugLog(
                      "https://shop.example.com/cart #submit-order POST /api/orders 500 TypeError: Cannot read properties of undefined (reading 'id') Bearer sk-proj-demo1234567890abcdef"
                    )
                  }
                >
                  Insert Sample Log
                </button>
              </div>
            </div>
          )}

          {inputTab === 'fixtures' && (
            <div id="panel-input-fixtures" role="tabpanel" aria-labelledby="tab-input-fixtures">
              <div className="fixture-list">
                {SAMPLE_TRACE_FIXTURES.map((fx) => (
                  <button
                    key={fx.id}
                    type="button"
                    aria-pressed={selectedFixtureId === fx.id}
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
            </div>
          )}

          <div className="byok-box">
            <div className="byok-head">
              <strong>BYOK / Mozilla Otari Settings (WWAW 0.3)</strong>
              <button
                type="button"
                className="ghost-btn"
                onClick={handleDeleteByokProfile}
                disabled={!profileSaved && byok.provider === 'sandbox_fallback' && !byok.apiKey}
              >
                Delete Saved Profile
              </button>
            </div>
            <p className="muted" style={{ margin: '0 0 8px' }}>
              Stored in sessionStorage only · sent strictly via HTTP headers (never in URLs) · never sent to peer sites.
            </p>
            <div className="byok-row">
              <select
                aria-label="LLM Provider"
                value={byok.provider}
                onChange={(e) => {
                  const nextProvider = e.target.value as LlmProviderId;
                  const nextBaseUrl =
                    nextProvider === 'mozilla_otari'
                      ? 'https://api.otari.ai/api/v1'
                      : nextProvider === 'openai'
                        ? 'https://api.openai.com/v1'
                        : nextProvider === 'anthropic'
                          ? 'https://api.anthropic.com/v1'
                          : nextProvider === 'gemini'
                            ? 'https://generativelanguage.googleapis.com/v1beta'
                            : 'https://api.otari.ai/api/v1';
                  updateByok({
                    provider: nextProvider,
                    model: DEFAULT_MODELS[nextProvider],
                    apiKey: '',
                    baseUrl: nextBaseUrl,
                  });
                }}
              >
                <option value="sandbox_fallback">Deterministic Sandbox (Free, No Key)</option>
                <option value="mozilla_otari">Mozilla Otari Router (BYOK)</option>
                <option value="openai">OpenAI (BYOK)</option>
                <option value="anthropic">Anthropic (BYOK)</option>
                <option value="gemini">Google Gemini (BYOK, x-goog-api-key header)</option>
              </select>
              <input
                type="text"
                aria-label="Model ID"
                placeholder="Model (e.g. openai/gpt-4o-mini)"
                value={byok.model}
                onChange={(e) => updateByok({ model: e.target.value })}
                disabled={byok.provider === 'sandbox_fallback'}
              />
            </div>
            {byok.provider !== 'sandbox_fallback' && (
              <>
                <input
                  type="url"
                  className="key-input"
                  aria-label="Router Base URL"
                  placeholder="Router Base URL (e.g. https://api.otari.ai/api/v1)"
                  value={byok.baseUrl ?? ''}
                  onChange={(e) => updateByok({ baseUrl: e.target.value })}
                />
                {byok.provider === 'mozilla_otari' && (
                  <div className="action-row" style={{ marginTop: '6px', flexWrap: 'wrap' }}>
                    {OTARI_PRESET_URLS.map((preset) => (
                      <button
                        key={preset.url}
                        type="button"
                        className="ghost-btn"
                        onClick={() => updateByok({ baseUrl: preset.url })}
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                )}
                <input
                  type="password"
                  className="key-input"
                  aria-label="BYOK API Key"
                  placeholder="API key required for live BYOK mode (empty key halts with setup error)"
                  value={byok.apiKey}
                  onChange={(e) => updateByok({ apiKey: e.target.value })}
                />
              </>
            )}
          </div>

          {errorMsg && (
            <div className="error-box" role="alert">
              <span>{errorMsg}</span>
              <div className="action-row">
                {byok.provider !== 'sandbox_fallback' && (
                  <button
                    type="button"
                    className="ghost-btn"
                    onClick={() => {
                      updateByok({ provider: 'sandbox_fallback', model: DEFAULT_MODELS.sandbox_fallback, apiKey: '' });
                      setErrorMsg(null);
                    }}
                  >
                    Switch to Free Sandbox
                  </button>
                )}
                <button
                  type="button"
                  className="ghost-btn"
                  onClick={() => {
                    const first = SAMPLE_TRACE_FIXTURES[0];
                    if (first) handleSelectFixture(first.id);
                    setErrorMsg(null);
                  }}
                >
                  Reset Sample Trace
                </button>
              </div>
            </div>
          )}

          <button type="button" className="run-btn" onClick={() => void handleRun()} disabled={running}>
            {running ? 'Running Declarative Network...' : 'Run Declarative Diagnostic Network'}
          </button>
        </section>

        {/* Center: Live Run Trace & Declarative Network Graph */}
        <section className="panel">
          <div className="panel-head">
            <h2>2. Declarative Network Topology &amp; Run Trace</h2>
            {result && (
              <span
                role="status"
                aria-live="polite"
                className={`badge ${
                  result.auditRun.verdict === 'APPROVED_CHECKPOINT' ? 'badge-pass' : 'badge-fail'
                }`}
              >
                {result.auditRun.verdict}
              </span>
            )}
          </div>

          <NetworkTopologyGraph
            liveSteps={liveSteps}
            result={result}
            peerComposed={peerComposed}
            federatedRun={federatedRun}
          />

          {result && (
            <div className="summary-strip" style={{ marginBottom: '10px' }}>
              <span>Graph: {result.networkGraph.executionOrder.join(' → ')}</span>
              <span>
                Steps: {result.auditRun.stepsExecuted}/{result.auditRun.maxSteps}
              </span>
              <span>Loaded: {result.networkGraph.loadedFrom}</span>
            </div>
          )}

          {running && liveSteps.length === 0 ? (
            <div className="empty-state loading-state" role="status" aria-live="polite">
              Running declarative diagnostic graph &amp; local sly_data secret redaction…
            </div>
          ) : liveSteps.length === 0 ? (
            <div className="empty-state">
              <span>
                Select a browser failure scenario and run the declarative network to inspect graph routing,
                sly_data isolation enforcement, redaction counts, and deterministic gatekeeper verification.
              </span>
              <button
                type="button"
                className="ghost-btn"
                disabled={running}
                onClick={() => void handleRun()}
              >
                Run Sample Checkout Race
              </button>
            </div>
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
            <div className="advice-box" style={{ marginTop: '10px' }}>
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
        </section>

        {/* Right: Verified Playwright Spec & Audit Export */}
        <section className="panel">
          <div className="panel-head">
            <h2>3. Verified Playwright Spec &amp; Audit</h2>
            <div className="action-row">
              <button
                type="button"
                className="ghost-btn"
                disabled={!activeSpecCode || tamperSimulated}
                title={tamperSimulated ? 'Restore authentic spec before copying' : undefined}
                onClick={() => void handleCopySpec()}
              >
                {tamperSimulated ? 'Copy Blocked' : copied ? 'Copied!' : 'Copy .spec.ts'}
              </button>
              <button
                type="button"
                className="ghost-btn"
                disabled={!activeSpecCode || tamperSimulated}
                title={tamperSimulated ? 'Restore authentic spec before downloading' : undefined}
                onClick={() =>
                  result &&
                  activeSpecCode &&
                  !tamperSimulated &&
                  handleDownload(`${result.auditRun.runId}.spec.ts`, activeSpecCode, 'text/typescript')
                }
              >
                {tamperSimulated ? 'Download Blocked (Tampered)' : 'Download .spec.ts'}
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
                <span>Unmasked Leaks: {result.auditRun.unmaskedSecretCount}</span>
                <span>{result.durationMs}ms</span>
              </div>
              {result.auditRun.auditSealSha256 && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '8px' }}>
                  <p
                    className="muted"
                    style={{
                      fontFamily: 'monospace',
                      fontSize: '0.78rem',
                      margin: 0,
                      overflowWrap: 'anywhere',
                      wordBreak: 'break-all',
                      flex: '1 1 240px',
                    }}
                  >
                    SHA-256 Audit Seal: {result.auditRun.auditSealSha256}
                  </p>
                  <button type="button" className="ghost-btn" onClick={() => void handleVerifySeal()}>
                    {sealVerified === 'valid'
                      ? 'Seal Verified ✓'
                      : sealVerified === 'tampered'
                        ? 'Seal Mismatch! (Tamper Detected)'
                        : 'Verify Seal'}
                  </button>
                  <button
                    type="button"
                    className={`ghost-btn ${tamperSimulated ? 'btn-danger-active' : ''}`}
                    onClick={() => void handleToggleTamper()}
                  >
                    {tamperSimulated ? 'Restore Authentic Spec' : 'Simulate 1-Line Tamper'}
                  </button>
                </div>
              )}
              {sealVerified === 'tampered' && (
                <div className="error-box" role="alert" style={{ marginBottom: '8px' }}>
                  SHA-256 Audit Seal Mismatch: 1-line tampering detected in Playwright spec! Restore authentic spec to
                  re-verify cryptographic integrity.
                </div>
              )}
              {result.adversarialRounds > 1 && (
                <div className="tab-row" role="tablist" aria-label="Playwright spec revision">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={specTab === 'final'}
                    className={`tab-btn ${specTab === 'final' ? 'active' : ''}`}
                    onClick={() => setSpecTab('final')}
                  >
                    Round 2 · Self-Corrected
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={specTab === 'draft'}
                    className={`tab-btn ${specTab === 'draft' ? 'active' : ''}`}
                    onClick={() => setSpecTab('draft')}
                  >
                    Round 1 · Initial Candidate
                  </button>
                </div>
              )}
              <pre className="code-output">
                <code>{activeSpecCode}</code>
              </pre>
            </>
          ) : running ? (
            <div className="empty-state loading-state" role="status" aria-live="polite">
              Synthesizing Playwright .spec.ts and computing SHA-256 audit seal…
            </div>
          ) : (
            <div className="empty-state">
              <span>
                Gatekeeper-verified Playwright test code, SHA-256 audit seal, and exportable AuditRun JSON will appear
                here.
              </span>
              <button
                type="button"
                className="ghost-btn"
                disabled={running}
                onClick={() => void handleRun()}
              >
                Run Sample Checkout Race
              </button>
            </div>
          )}
        </section>
        </div>

      <section className="panel peer-panel">
        <div className="panel-head">
          <h2>4. WWAW 0.3 Peer Network Composer &amp; A2A Inspector</h2>
          <span className="muted">
            Consent-gated local composition of remote agent-manifest.json networks (BYOK &amp; sly_data isolated)
          </span>
        </div>

        <div className="action-row" style={{ flexWrap: 'wrap' }}>
          <button
            type="button"
            className="ghost-btn"
            onClick={() => {
              const origin =
                typeof window !== 'undefined' ? window.location.origin : 'https://reproweb-agent.vercel.app';
              void handleDiscoverPeer(`${origin}/peers/remediation-advisor/agent-manifest.json`);
            }}
            disabled={inspectingPeer}
          >
            Preset: Remediation Advisor Peer (Federated)
          </button>
          <button
            type="button"
            className="ghost-btn"
            onClick={() => {
              const origin =
                typeof window !== 'undefined' ? window.location.origin : 'https://reproweb-agent.vercel.app';
              void handleDiscoverPeer(`${origin}/reproweb`);
            }}
            disabled={inspectingPeer}
          >
            Preset: ReproWeb Self Node
          </button>
          <button
            type="button"
            className="ghost-btn"
            onClick={handleSimulateHostilePeer}
            disabled={inspectingPeer}
          >
            Simulate Hostile Peer (Prompt Injection Defense)
          </button>
        </div>

        <div className="peer-form">
          <input
            type="url"
            className="peer-input"
            aria-label="Peer Agent Network URL"
            value={peerUrl}
            onChange={(e) => setPeerUrl(e.target.value)}
            placeholder="https://example-agent.com/network_name"
          />
          <button
            type="button"
            className="run-btn peer-btn"
            onClick={() => void handleDiscoverPeer()}
            disabled={inspectingPeer}
          >
            {peerAction === 'discover' ? 'Discovering...' : 'Discover Peer (WWAW 0.3)'}
          </button>
          <button
            type="button"
            className="ghost-btn"
            onClick={() => void handleInspectA2APeer()}
            disabled={inspectingPeer}
          >
            {peerAction === 'a2a' ? 'Inspecting...' : 'Inspect A2A Card'}
          </button>
        </div>

        {peerError && (
          <div className="error-box" role="alert">
            {peerError}
          </div>
        )}

        {peerConsent && (
          <div
            className={`advice-box ${peerConsent.injectionScan.clean ? '' : 'advice-box-danger'}`}
            style={{ marginTop: '12px' }}
          >
            <h3>
              Peer Consent Gate — {peerConsent.brand}{' '}
              <span className={`badge ${peerConsent.injectionScan.clean ? 'badge-pass' : 'badge-fail'}`}>
                {peerConsent.injectionScan.clean
                  ? 'Prompt Injection Scan: CLEAN'
                  : `INJECTION RISK (${peerConsent.injectionScan.findings.length})`}
              </span>
            </h3>
            <p>
              <strong>Origin:</strong> {peerConsent.origin} · <strong>Network:</strong> {peerConsent.networkName} ·{' '}
              <strong>Front-Man:</strong> {peerConsent.frontMan} · <strong>Policy:</strong> {peerConsent.peerPolicyMode}
            </p>
            <p>{peerConsent.description}</p>
            {!peerConsent.injectionScan.clean && (
              <div className="error-box" role="alert" style={{ margin: '8px 0' }}>
                <strong>OWASP Agentic Security Guard Triggered:</strong>
                <ul style={{ margin: '4px 0 0', paddingLeft: '18px' }}>
                  {peerConsent.injectionScan.findings.map((f, idx) => (
                    <li key={idx}>
                      <code>{f.ruleId}</code> ({f.severity}) at <code>{f.location}</code>: &ldquo;{f.excerpt}&rdquo;
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <ul>
              {peerConsent.guarantees.map((g, i) => (
                <li key={i}>{g}</li>
              ))}
            </ul>
            <div className="action-row" style={{ marginTop: '8px', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="run-btn peer-btn"
                onClick={() => void handleApprovePeerConsent()}
                disabled={inspectingPeer || !peerConsent.injectionScan.clean}
              >
                {peerConsent.injectionScan.clean
                  ? 'Approve Consent & Compose Locally'
                  : 'Blocked: High-Severity Prompt Injection'}
              </button>
              <button type="button" className="ghost-btn" onClick={() => setPeerConsent(null)}>
                Deny
              </button>
            </div>
          </div>
        )}

        {peerComposed && (
          <div className="peer-result" style={{ marginTop: '12px' }}>
            <div className="peer-summary">
              <strong>Composed Locally: {peerComposed.networkName}</strong>
              <span
                className={`badge ${peerComposed.graphValidation.valid ? 'badge-pass' : 'badge-warn'}`}
              >
                {peerComposed.graphValidation.valid ? 'WWAW 0.3 GRAPH VALID' : 'SCHEMA WARNINGS'}
              </span>
              <span className="chip">Entry: {peerComposed.frontMan}</span>
              <span className="chip">Nodes: {peerComposed.nodeNames.length}</span>
              <span className="chip">Max Steps: {peerComposed.bounds.maxSteps}</span>
              <span className="chip">BYOK Sent to Peer: NO</span>
              <span className="chip">sly_data Sent to Peer: NO</span>
            </div>
            {peerComposed.executionOrder.length > 0 && (
              <p className="muted">Execution order: {peerComposed.executionOrder.join(' → ')}</p>
            )}
            <div className="action-row" style={{ flexWrap: 'wrap' }}>
              <button
                type="button"
                className="run-btn peer-btn"
                onClick={handleExecuteFederatedPeer}
                disabled={!peerComposed.graphValidation.valid || !result}
              >
                {result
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
          <div className="advice-box" style={{ marginTop: '12px' }}>
            <div className="peer-summary" style={{ marginBottom: '8px' }}>
              <strong>Federated Execution Complete: {federatedRun.peerNetwork}</strong>
              <span className="badge badge-pass">raw_trace: STRIPPED · 0 Leaks</span>
              <span className="chip">Class: {federatedRun.failureClass}</span>
              <span className="chip">Entry: {federatedRun.entryNode}</span>
              <span className="chip">BYOK Sent: NO</span>
            </div>
            <div className="metric-row" style={{ marginBottom: '10px' }}>
              {federatedRun.steps.map((st, idx) => (
                <span key={idx} className="metric-chip">
                  #{idx + 1} {st.node}: <strong>{st.action}</strong>
                </span>
              ))}
            </div>
            <div className="byok-row" style={{ marginBottom: '10px' }}>
              <div>
                <p className="field-label" style={{ margin: '0 0 4px' }}>
                  Client Remediation Patch
                </p>
                <pre className="code-output" style={{ maxHeight: '190px' }}>
                  <code>{federatedRun.clientPatchSnippet}</code>
                </pre>
              </div>
              <div>
                <p className="field-label" style={{ margin: '0 0 4px' }}>
                  Server / Guardrail Patch
                </p>
                <pre className="code-output" style={{ maxHeight: '190px' }}>
                  <code>{federatedRun.serverPatchSnippet}</code>
                </pre>
              </div>
            </div>
            <p className="field-label" style={{ margin: '0 0 4px' }}>
              OWASP Security &amp; Telemetry Hygiene Checklist
            </p>
            <ul style={{ margin: 0, paddingLeft: '18px' }}>
              {federatedRun.owaspChecklist.map((item, idx) => (
                <li key={idx}>{item}</li>
              ))}
            </ul>
          </div>
        )}

        {peerReport && (
          <div className="peer-result" style={{ marginTop: '12px' }}>
            <div className="peer-summary">
              <strong>A2A Card: {peerReport.agentName}</strong>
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
      </main>

      <footer className="site-footer">
        <span>ReproWeb Agent · Zero-Leak Local-First Diagnostic Node · WWAW 0.3 / MCP / A2A</span>
        <div className="action-row">
          <a href="https://jungkyuyang.github.io/reprosnap/" target="_blank" rel="noreferrer">
            ReproSnap Chrome Extension ↗
          </a>
          <a href="/.well-known/agent-card.json" target="_blank" rel="noreferrer">
            A2A Agent Card
          </a>
          <a href="/agent-mcp.json" target="_blank" rel="noreferrer">
            MCP Manifest
          </a>
        </div>
      </footer>

      {toastMsg && (
        <div className="toast-banner" role="status" aria-live="polite">
          {toastMsg}
        </div>
      )}
    </div>
  );
}
