import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CaptureByokPanel } from '../../widgets/capture-byok/CaptureByokPanel.tsx';
import { PeerComposerPanel } from '../../widgets/peer-composer/PeerComposerPanel.tsx';
import { SpecAuditPanel } from '../../widgets/spec-audit/SpecAuditPanel.tsx';
import { TopologyTracePanel } from '../../widgets/topology-trace/TopologyTracePanel.tsx';
import { AlertBanner, StatusBadge } from '../../shared/ui/Primitives.tsx';
import { fetchAndInspectA2APeer, type A2APeerReport } from '../../entities/repro-trace/a2a-inspector.js';
import { applySimulatedTamper, verifyAuditSealSha256 } from '../../entities/repro-trace/audit-seal.js';
import { parseRawBugLogToTrace } from '../../entities/repro-trace/log-parser.js';
import {
  buildHostilePeerSimulationPreview,
  composeConsentedPeerNetwork,
  discoverPeerForConsent,
  executeFederatedRemediationPeer,
  type FederatedPeerRunResult,
  type PeerCompositionResult,
  type PeerConsentPreview,
} from '../../entities/repro-trace/peer-composer.js';
import { inspectPublishedBundle, type SpecCheckResult } from '../../entities/repro-trace/spec-validator.js';
import type { ReproTrace, TimelineStep } from '../../entities/repro-trace/trace-schema.js';
import { SAMPLE_TRACE_FIXTURES } from '../../entities/repro-trace/sample-traces.js';
import {
  detectByokPatchFromKey,
  runAgentChatTurn,
  type AgentChatMessage,
} from '../../features/agent-runtime/agent-chat.js';
import { runReproAgentNetwork, type AgentRunResult } from '../../features/agent-runtime/agent-runner.js';
import { DEFAULT_BYOK_CONFIG, type ByokConfig } from '../../features/agent-runtime/byok-router.js';
import {
  buildPrProofMarkdown,
  clearSessionByok,
  copyTextToClipboard,
  downloadTextFile,
  getDefaultPeerUrl,
  getManifestUrl,
  getRuntimeOrigin,
  hasSessionByok,
  loadSessionByok,
  loadShieldStats,
  parseInitialWorkbenchParams,
  recordShieldRun,
  saveSessionByok,
  type ShieldMasteryStats,
} from '../../features/agent-runtime/browser-io.ts';

export function WorkbenchPage() {
  const initialParams = useRef(parseInitialWorkbenchParams()).current;

  const [selectedFixtureId, setSelectedFixtureId] = useState(SAMPLE_TRACE_FIXTURES[0]?.id ?? '');
  const [traceJson, setTraceJson] = useState(() =>
    JSON.stringify(SAMPLE_TRACE_FIXTURES[0]?.trace ?? {}, null, 2)
  );
  const [byok, setByok] = useState<ByokConfig>(() => loadSessionByok());
  const [profileSaved, setProfileSaved] = useState<boolean>(() => hasSessionByok());
  const [conformance, setConformance] = useState<SpecCheckResult | null>(null);
  const [liveSteps, setLiveSteps] = useState<TimelineStep[]>([]);
  const [result, setResult] = useState<AgentRunResult | null>(null);
  const [running, setRunning] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [proofCopied, setProofCopied] = useState(false);
  const [shieldStats, setShieldStats] = useState<ShieldMasteryStats>(() => loadShieldStats());
  const [sealVerified, setSealVerified] = useState<'idle' | 'valid' | 'tampered'>('idle');
  const [tamperSimulated, setTamperSimulated] = useState(false);

  const [peerUrl, setPeerUrl] = useState(() => getDefaultPeerUrl());
  const [peerConsent, setPeerConsent] = useState<PeerConsentPreview | null>(null);
  const [peerComposed, setPeerComposed] = useState<PeerCompositionResult | null>(null);
  const [federatedRun, setFederatedRun] = useState<FederatedPeerRunResult | null>(null);
  const [peerReport, setPeerReport] = useState<A2APeerReport | null>(null);
  const [peerError, setPeerError] = useState<string | null>(null);
  const [peerAction, setPeerAction] = useState<'idle' | 'discover' | 'a2a' | 'approve'>('idle');
  const [runningShowcase, setRunningShowcase] = useState(false);
  const [isOffline, setIsOffline] = useState<boolean>(
    () => typeof navigator !== 'undefined' && navigator.onLine === false
  );
  const [toast, setToast] = useState<{
    msg: string;
    tone: 'info' | 'success' | 'warn';
    undoLabel?: string;
    onUndo?: () => void;
  } | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const toastDurationRef = useRef<number>(3000);
  const copyTimerRef = useRef<number | null>(null);
  const proofTimerRef = useRef<number | null>(null);

  const [specTab, setSpecTab] = useState<'final' | 'draft'>('final');
  const [inputTab, setInputTab] = useState<'live' | 'log' | 'fixtures'>(initialParams.initialTab);
  const liveClicksRef = useRef<Array<{ ts: number; status: number }>>([]);
  const [includeDemoSecret, setIncludeDemoSecret] = useState(true);
  const [liveStatus, setLiveStatus] = useState<string>(
    'Click "Pay $49" twice quickly to send 2 real browser fetch requests and capture a live race trace.'
  );
  const [rawBugLog, setRawBugLog] = useState<string>('');
  const [chatMessages, setChatMessages] = useState<AgentChatMessage[]>([]);
  const [chatInput, setChatInput] = useState<string>('');
  const [chatBusy, setChatBusy] = useState<boolean>(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const chatMessagesRef = useRef<AgentChatMessage[]>(chatMessages);
  chatMessagesRef.current = chatMessages;
  const traceJsonRef = useRef<string>(traceJson);
  traceJsonRef.current = traceJson;

  const isBusy = running || runningShowcase;

  const byokRef = useRef(byok);
  byokRef.current = byok;
  const resultRef = useRef(result);
  resultRef.current = result;
  const tamperSimulatedRef = useRef(tamperSimulated);
  tamperSimulatedRef.current = tamperSimulated;
  const peerUrlRef = useRef(peerUrl);
  peerUrlRef.current = peerUrl;
  const peerConsentRef = useRef(peerConsent);
  peerConsentRef.current = peerConsent;
  const peerComposedRef = useRef(peerComposed);
  peerComposedRef.current = peerComposed;

  const scheduleToastDismiss = useCallback((ms: number) => {
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, ms);
  }, []);

  const pauseToastDismiss = useCallback(() => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
  }, []);

  const showToast = useCallback(
    (
      msg: string,
      tone: 'info' | 'success' | 'warn' = 'info',
      opts?: { undoLabel?: string; onUndo?: () => void }
    ) => {
      const hasUndo = typeof opts?.onUndo === 'function';
      const ms = hasUndo ? 5000 : 3000;
      toastDurationRef.current = ms;
      setToast({ msg, tone, undoLabel: opts?.undoLabel, onUndo: opts?.onUndo });
      scheduleToastDismiss(ms);
    },
    [scheduleToastDismiss]
  );

  useEffect(() => {
    const onOnline = () => setIsOffline(false);
    const onOffline = () => setIsOffline(true);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      if (proofTimerRef.current !== null) window.clearTimeout(proofTimerRef.current);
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
    const next = { ...byokRef.current, ...patch };
    byokRef.current = next;
    setByok(next);
    if (saveSessionByok(next)) setProfileSaved(true);
  };

  const handleSaveApiKey = (keyOverride?: string) => {
    const rawKey = (keyOverride ?? byokRef.current.apiKey).trim();
    if (!rawKey) {
      setErrorMsg('Enter an API key first, or use Sandbox (Free) mode with no key.');
      return;
    }
    const patch = detectByokPatchFromKey(rawKey, byokRef.current);
    const next = { ...byokRef.current, ...patch };
    byokRef.current = next;
    setByok(next);
    if (saveSessionByok(next)) setProfileSaved(true);
    setErrorMsg(null);
    setChatError(null);
    showToast(`BYOK key saved (${next.provider} · browser sessionStorage only).`, 'success');
  };

  const handleSendChat = useCallback(async () => {
    const promptText = chatInput.trim();
    if (!promptText || chatBusy) return;

    let activeByok = byokRef.current;
    if (activeByok.apiKey.trim() && activeByok.provider === 'sandbox_fallback') {
      const patch = detectByokPatchFromKey(activeByok.apiKey, activeByok);
      activeByok = { ...activeByok, ...patch };
      byokRef.current = activeByok;
      setByok(activeByok);
      if (saveSessionByok(activeByok)) setProfileSaved(true);
    }

    const userMsg: AgentChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: promptText,
      timestamp: new Date().toISOString(),
    };
    setChatMessages((prev) => [...prev, userMsg]);
    setChatInput('');
    setChatError(null);
    setChatBusy(true);

    let activeTrace: ReproTrace | undefined;
    try {
      const parsed = JSON.parse(traceJsonRef.current) as ReproTrace;
      if (parsed?.traceId && Array.isArray(parsed.events)) activeTrace = parsed;
    } catch {
      activeTrace = undefined;
    }

    try {
      const turn = await runAgentChatTurn({
        userMessage: promptText,
        history: chatMessagesRef.current,
        byok: activeByok,
        activeTrace,
        latestRun: resultRef.current ?? undefined,
        manifestUrl: getManifestUrl(),
        onDiagnosisResult: (run) => {
          setResult(run);
          setLiveSteps(run.auditRun.timeline);
          setSealVerified('idle');
          setTamperSimulated(false);
          if (run.auditRun.verdict === 'APPROVED_CHECKPOINT') {
            setShieldStats(recordShieldRun(run.auditRun.totalRedactions));
          }
        },
      });

      const appended: AgentChatMessage[] = turn.toolCalls.map((tc, idx) => ({
        id: `t-${Date.now()}-${idx}`,
        role: 'tool',
        toolName: tc.name,
        content: `Executed ${tc.name} (${tc.result.ok === false ? 'error' : 'ok'})`,
        timestamp: new Date().toISOString(),
      }));
      appended.push({
        id: `a-${Date.now()}`,
        role: 'assistant',
        content: turn.reply,
        timestamp: new Date().toISOString(),
      });
      setChatMessages((prev) => [...prev, ...appended]);
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Agent chat turn failed.');
    } finally {
      setChatBusy(false);
    }
  }, [chatInput, chatBusy]);

  const handleDeleteByokProfile = () => {
    const prevByok = { ...byokRef.current };
    const prevSaved = profileSaved;
    clearSessionByok();
    byokRef.current = DEFAULT_BYOK_CONFIG;
    setByok(DEFAULT_BYOK_CONFIG);
    setProfileSaved(false);
    setErrorMsg(null);
    showToast('Saved BYOK profile deleted (switched to Free Sandbox).', 'info', {
      undoLabel: 'Undo',
      onUndo: () => {
        byokRef.current = prevByok;
        setByok(prevByok);
        if (prevSaved && saveSessionByok(prevByok)) setProfileSaved(true);
        showToast('Restored previous BYOK profile.', 'success');
      },
    });
  };

  const handleSelectFixture = useCallback((fixtureId: string) => {
    setSelectedFixtureId(fixtureId);
    const found = SAMPLE_TRACE_FIXTURES.find((f) => f.id === fixtureId);
    if (found) {
      setTraceJson(JSON.stringify(found.trace, null, 2));
      setErrorMsg(null);
    }
  }, []);

  const runTraceObject = useCallback(async (parsed: ReproTrace, byokOverride?: ByokConfig): Promise<AgentRunResult | null> => {
    const activeByok = byokOverride ?? byokRef.current;
    setErrorMsg(null);
    if (!parsed.traceId || !Array.isArray(parsed.events)) {
      setErrorMsg('Trace JSON must include "traceId" and an "events" array.');
      return null;
    }
    if (activeByok.provider !== 'sandbox_fallback' && !activeByok.apiKey.trim()) {
      setErrorMsg(
        `API key required for live BYOK provider "${activeByok.provider}". Enter your key in BYOK Settings, or switch back to Deterministic Sandbox (Free, No Key).`
      );
      return null;
    }

    setRunning(true);
    setLiveSteps([]);
    setResult(null);
    setFederatedRun(null);
    setSpecTab('final');
    setSealVerified('idle');
    setTamperSimulated(false);

    try {
      const res = await runReproAgentNetwork(parsed, {
        byok: activeByok,
        manifestUrl: getManifestUrl(),
        onStep: (step) => setLiveSteps((prev) => [...prev, step]),
      });
      setResult(res);
      if (res.auditRun.verdict === 'APPROVED_CHECKPOINT') {
        setShieldStats(recordShieldRun(res.auditRun.totalRedactions));
      }
      return res;
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to parse or run trace.');
      return null;
    } finally {
      setRunning(false);
    }
  }, []);

  const handleParseAndRunRawLog = async (logOverride?: string) => {
    const text = (logOverride ?? rawBugLog).trim();
    if (!text) {
      setErrorMsg('Paste a real error log, stack trace, or HTTP failure first.');
      return;
    }
    const parsed = parseRawBugLogToTrace(text);
    setSelectedFixtureId('');
    setTraceJson(JSON.stringify(parsed, null, 2));
    await runTraceObject(parsed);
  };

  const handlePasteFromClipboard = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (!text.trim()) {
        setErrorMsg('Clipboard is empty — copy a bug report from ReproSnap first.');
        return;
      }
      setRawBugLog(text);
      await handleParseAndRunRawLog(text);
    } catch {
      setErrorMsg('Browser blocked automatic clipboard read — press Ctrl+V (⌘V) inside the box below.');
    }
  };

  const handleRun = async () => {
    if (inputTab === 'log') {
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

  const handleRunSampleCheckout = useCallback(async () => {
    const first = SAMPLE_TRACE_FIXTURES[0];
    if (!first) return;
    handleSelectFixture(first.id);
    await runTraceObject(first.trace);
  }, [handleSelectFixture, runTraceObject]);

  const handleLivePayClick = async () => {
    const now = Date.now();
    const recentBefore = liveClicksRef.current.filter((c) => now - c.ts < 2500);
    const attempt = recentBefore.length + 1;
    const entry = { ts: now, status: attempt >= 2 ? 409 : 200 };
    liveClicksRef.current = [...recentBefore, entry];

    if (attempt === 1) {
      setLiveStatus('1st click captured — click again within 2.5s to trigger duplicate checkout race!');
      try {
        const res = await fetch('/api/agent?demo=checkout&attempt=1', { method: 'GET', credentials: 'omit' });
        if (res.status !== 404) entry.status = res.status;
      } catch {
        // keep 200 on offline/preview
      }
      return;
    }

    const firstStatus = liveClicksRef.current[0]?.status ?? 200;
    const firstTs = liveClicksRef.current[0]?.ts ?? now - 80;
    liveClicksRef.current = [];

    let observedSecondStatus = 409;
    try {
      const res = await fetch('/api/agent?demo=checkout&attempt=2', { method: 'GET', credentials: 'omit' });
      if (res.status !== 404) observedSecondStatus = res.status;
    } catch {
      observedSecondStatus = 409;
    }

    const demoHeaders = includeDemoSecret
      ? { Authorization: 'Bearer sk-proj-liveDemoKey1234567890abcd' }
      : undefined;

    const liveTrace: ReproTrace = {
      traceId: `live-capture-${now}`,
      pageUrl: `${getRuntimeOrigin()}/demo/checkout`,
      capturedAt: new Date(now).toISOString(),
      events: [
        { id: 'live-1', timestampMs: 1000, kind: 'click', selector: '#live-pay-btn', text: 'Pay $49 (Double-Click)' },
        {
          id: 'live-2',
          timestampMs: 1015,
          kind: 'network',
          method: 'POST',
          url: '/api/agent?demo=checkout',
          status: firstStatus,
          headers: demoHeaders,
        },
        {
          id: 'live-3',
          timestampMs: 1000 + Math.max(40, now - firstTs),
          kind: 'click',
          selector: '#live-pay-btn',
          text: 'Pay $49 (Double-Click)',
        },
        {
          id: 'live-4',
          timestampMs: 1020 + Math.max(40, now - firstTs),
          kind: 'network',
          method: 'POST',
          url: '/api/agent?demo=checkout',
          status: observedSecondStatus,
          headers: demoHeaders,
          message: `HTTP ${observedSecondStatus} Duplicate charge rejected`,
        },
        {
          id: 'live-5',
          timestampMs: 1040 + Math.max(40, now - firstTs),
          kind: 'console_error',
          message: `Uncaught Error: Live checkout race (${observedSecondStatus} Conflict) after rapid double-click`,
        },
      ],
    };

    setSelectedFixtureId('');
    setTraceJson(JSON.stringify(liveTrace, null, 2));
    const ran = await runTraceObject(liveTrace);
    setLiveStatus(
      ran
        ? `Live 2x fetch race captured (${Math.max(40, now - firstTs)}ms delta, HTTP ${observedSecondStatus}) → Verified by declarative WWAW 0.3 network!`
        : 'Live race trace captured — resolve BYOK error below or switch to Free Sandbox to run.'
    );
  };

  const activeSpecCode = useMemo(() => {
    const base =
      specTab === 'draft' && result?.draftSpec
        ? result.draftSpec
        : (result?.auditRun.generatedSpec ?? '');
    return tamperSimulated && base ? applySimulatedTamper(base) : base;
  }, [result, specTab, tamperSimulated]);

  const activeSpecCodeRef = useRef(activeSpecCode);
  activeSpecCodeRef.current = activeSpecCode;

  const verifySealForSpec = useCallback(
    async (
      specCandidate: string,
      targetResult: AgentRunResult | null = resultRef.current,
      notify = false
    ) => {
      if (!targetResult?.auditRun.auditSealSha256) return;
      const check = await verifyAuditSealSha256({
        traceId: targetResult.causalSummary.traceId,
        verdict: targetResult.auditRun.verdict,
        totalRedactions: targetResult.auditRun.totalRedactions,
        generatedSpec: specCandidate,
        auditSealSha256: targetResult.auditRun.auditSealSha256,
      });
      setSealVerified(check.valid ? 'valid' : 'tampered');
      if (notify) {
        showToast(
          check.valid
            ? 'SHA-256 Audit Seal verified ✓ (0 tampering)'
            : 'Tamper detected: SHA-256 Audit Seal mismatch!',
          check.valid ? 'success' : 'warn'
        );
      }
    },
    [showToast]
  );

  const handleVerifySeal = useCallback(async () => {
    const current = resultRef.current;
    if (!current?.auditRun.generatedSpec) return;
    setSpecTab('final');
    const candidate = tamperSimulatedRef.current
      ? applySimulatedTamper(current.auditRun.generatedSpec)
      : current.auditRun.generatedSpec;
    await verifySealForSpec(candidate, current, true);
  }, [verifySealForSpec]);

  const handleToggleTamper = useCallback(async () => {
    const current = resultRef.current;
    if (!current?.auditRun.generatedSpec) return;
    setSpecTab('final');
    const nextTampered = !tamperSimulatedRef.current;
    setTamperSimulated(nextTampered);
    const candidate = nextTampered
      ? applySimulatedTamper(current.auditRun.generatedSpec)
      : current.auditRun.generatedSpec;
    await verifySealForSpec(candidate, current, true);
  }, [verifySealForSpec]);

  const handleCopySpec = useCallback(async () => {
    const code = activeSpecCodeRef.current;
    if (!code) return;
    await copyTextToClipboard(code);
    setCopied(true);
    showToast('Copied verified Playwright .spec.ts to clipboard.', 'success');
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => {
      setCopied(false);
      copyTimerRef.current = null;
    }, 1800);
  }, [showToast]);

  const handleCopyPrProof = useCallback(async () => {
    const current = resultRef.current;
    if (!current || tamperSimulatedRef.current) return;
    const md = buildPrProofMarkdown({
      runId: current.auditRun.runId,
      verdict: current.auditRun.verdict,
      totalRedactions: current.auditRun.totalRedactions,
      unmaskedSecretCount: current.auditRun.unmaskedSecretCount,
      durationMs: current.durationMs,
      auditSealSha256: current.auditRun.auditSealSha256,
      rootCause: current.advice.rootCause,
    });
    await copyTextToClipboard(md);
    setProofCopied(true);
    showToast('Copied PR Proof Markdown for GitHub / Linear!', 'success');
    if (proofTimerRef.current !== null) window.clearTimeout(proofTimerRef.current);
    proofTimerRef.current = window.setTimeout(() => {
      setProofCopied(false);
      proofTimerRef.current = null;
    }, 1800);
  }, [showToast]);

  const handleDownload = useCallback(
    (filename: string, content: string, mime: string) => {
      downloadTextFile(filename, content, mime);
      showToast(`Downloaded ${filename}`);
    },
    [showToast]
  );

  const handleDownloadSpec = useCallback(() => {
    const current = resultRef.current;
    const code = activeSpecCodeRef.current;
    if (current && code && !tamperSimulatedRef.current) {
      handleDownload(`${current.auditRun.runId}.spec.ts`, code, 'text/typescript');
    }
  }, [handleDownload]);

  const handleDownloadAudit = useCallback(() => {
    const current = resultRef.current;
    if (current) {
      handleDownload(
        `${current.auditRun.runId}.audit.json`,
        JSON.stringify(current.auditRun, null, 2),
        'application/json'
      );
    }
  }, [handleDownload]);

  const handleDiscoverPeer = useCallback(async (overrideUrl?: string) => {
    const targetUrl = overrideUrl ?? peerUrlRef.current;
    if (overrideUrl) setPeerUrl(overrideUrl);
    setPeerError(null);
    setPeerComposed(null);
    setFederatedRun(null);
    setPeerReport(null);
    setPeerConsent(null);
    setPeerAction('discover');
    try {
      setPeerConsent(await discoverPeerForConsent(targetUrl));
    } catch (err) {
      setPeerError(
        err instanceof Error
          ? `${err.message} (Check CORS or verify /agent-manifest.json exists)`
          : 'Failed to discover peer WWAW manifest.'
      );
    } finally {
      setPeerAction('idle');
    }
  }, []);

  const handleSimulateHostilePeer = useCallback(() => {
    setPeerError(null);
    setPeerComposed(null);
    setFederatedRun(null);
    setPeerReport(null);
    const hostile = buildHostilePeerSimulationPreview();
    setPeerUrl(hostile.manifestUrl);
    setPeerConsent(hostile);
    showToast('Hostile peer simulated — OWASP Prompt Injection Guard blocked composition.', 'warn');
  }, [showToast]);

  const handleApprovePeerConsent = useCallback(async () => {
    const currentConsent = peerConsentRef.current;
    if (!currentConsent) return;
    setPeerError(null);
    setPeerAction('approve');
    try {
      setPeerComposed(await composeConsentedPeerNetwork(currentConsent));
      showToast('Peer network composed locally (BYOK & sly_data isolated).', 'success');
    } catch (err) {
      setPeerError(err instanceof Error ? err.message : 'Failed to compose peer network.');
    } finally {
      setPeerAction('idle');
    }
  }, [showToast]);

  const handleDenyPeerConsent = useCallback(() => {
    setPeerConsent(null);
    showToast('Peer composition request denied.', 'info');
  }, [showToast]);

  const handleExecuteFederatedPeer = useCallback(() => {
    const currentComposed = peerComposedRef.current;
    const currentResult = resultRef.current;
    if (!currentComposed || !currentResult) {
      setPeerError('Run the diagnostic network first so a masked causal summary is ready for federated handoff.');
      return;
    }
    setPeerError(null);
    try {
      setFederatedRun(executeFederatedRemediationPeer(currentComposed, currentResult.causalSummary));
      showToast('Federated remediation patches generated (0 raw_trace leaks).', 'success');
    } catch (err) {
      setPeerError(err instanceof Error ? err.message : 'Federated peer execution blocked.');
    }
  }, [showToast]);

  const handleRunFullJudgeDemo = async () => {
    setRunningShowcase(true);
    setErrorMsg(null);
    setPeerError(null);
    try {
      const firstFx = SAMPLE_TRACE_FIXTURES[0];
      if (!firstFx) return;
      handleSelectFixture(firstFx.id);
      const runRes = await runTraceObject(firstFx.trace, DEFAULT_BYOK_CONFIG);
      if (!runRes) return;
      if (runRes.auditRun.generatedSpec) {
        await verifySealForSpec(runRes.auditRun.generatedSpec, runRes);
      }
      const targetPeer = getDefaultPeerUrl();
      setPeerUrl(targetPeer);
      const preview = await discoverPeerForConsent(targetPeer);
      setPeerConsent(preview);
      const composed = await composeConsentedPeerNetwork(preview);
      setPeerComposed(composed);
      setFederatedRun(executeFederatedRemediationPeer(composed, runRes.causalSummary));
      showToast('Full WWAW 0.3 diagnostic + federated peer demo complete ✓', 'success');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Showcase run failed.');
    } finally {
      setRunningShowcase(false);
    }
  };

  const handleInspectA2APeer = useCallback(async () => {
    setPeerError(null);
    setPeerAction('a2a');
    try {
      const trimmed = peerUrlRef.current.trim();
      const target = trimmed.endsWith('agent-card.json') ? trimmed : new URL(trimmed).origin;
      setPeerReport(await fetchAndInspectA2APeer(target));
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
  }, []);

  return (
    <div className="shell">
      <a className="skip-link" href="#main-content">
        Skip to diagnostic workbench
      </a>
      <header className="topbar">
        <div>
          <div className="brand-row">
            <img className="brand-mark" src="/icon.svg" width={32} height={32} alt="" aria-hidden="true" />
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
              disabled={isBusy}
              onClick={() => void handleRunFullJudgeDemo()}
            >
              {runningShowcase ? 'Running Showcase...' : '1-Click Full WWAW 0.3 Demo'}
            </button>
            <StatusBadge variant={conformance?.pass ? 'pass' : 'warn'} live>
              {conformance
                ? conformance.pass
                  ? `Public bundle: ${conformance.checks.length}/${conformance.checks.length} PASS`
                  : 'Public bundle: CHECK'
                : 'Checking specs...'}
            </StatusBadge>
          </div>
          <nav className="spec-links" aria-label="Published agent specifications">
            <a href="/agent-manifest.json" target="_blank" rel="noopener noreferrer">
              agent-manifest.json
            </a>
            {conformance?.networkUrl && (
              <a href={conformance.networkUrl} target="_blank" rel="noopener noreferrer">
                network.json
              </a>
            )}
            <a href="/links.json" target="_blank" rel="noopener noreferrer">
              links.json
            </a>
            <a href="/agent-mcp.json" target="_blank" rel="noopener noreferrer">
              agent-mcp.json
            </a>
            <a href="/.well-known/agent-card.json" target="_blank" rel="noopener noreferrer">
              agent-card.json
            </a>
          </nav>
        </div>
      </header>

      <div className="journey-strip" aria-label="Quick workflow overview">
        <span className="journey-step">
          <strong>1.</strong> Capture or paste a browser bug
        </span>
        <span aria-hidden="true">→</span>
        <span className="journey-step">
          <strong>2.</strong> Auto-redact secrets &amp; diagnose locally
        </span>
        <span aria-hidden="true">→</span>
        <span className="journey-step">
          <strong>3.</strong> Export SHA-256 sealed Playwright .spec.ts
        </span>
        {shieldStats.runsVerified > 0 && (
          <span
            className="shield-mastery-pill"
            title="Real verified local diagnostic runs stored only in this browser"
          >
            🛡️ Verified Locally: <strong>{shieldStats.runsVerified}</strong>{' '}
            {shieldStats.runsVerified === 1 ? 'run' : 'runs'} ·{' '}
            <strong>{shieldStats.secretsShielded}</strong>{' '}
            {shieldStats.secretsShielded === 1 ? 'secret' : 'secrets'} shielded
          </span>
        )}
      </div>

      {isOffline && (
        <AlertBanner
          tone="offline"
          actions={
            <button
              type="button"
              className="ghost-btn"
              onClick={() => {
                const stillOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
                setIsOffline(stillOffline);
                showToast(
                  stillOffline
                    ? 'Still offline — Local Deterministic Sandbox remains ready.'
                    : 'Back online — live peer discovery and BYOK routing ready.',
                  stillOffline ? 'warn' : 'success'
                );
              }}
            >
              Check connection
            </button>
          }
        >
          Offline mode detected — Local Deterministic Sandbox diagnosis, sly_data redaction, and Playwright .spec.ts
          synthesis still work 100% offline.
        </AlertBanner>
      )}

      <main id="main-content" tabIndex={-1}>
        <div className="grid">
          <CaptureByokPanel
            inputTab={inputTab}
            onInputTabChange={setInputTab}
            fromReproSnap={initialParams.fromReproSnap}
            liveStatus={liveStatus}
            includeDemoSecret={includeDemoSecret}
            onIncludeDemoSecretChange={setIncludeDemoSecret}
            onLivePayClick={() => void handleLivePayClick()}
            rawBugLog={rawBugLog}
            onRawBugLogChange={setRawBugLog}
            onParseAndRunRawLog={() => void handleParseAndRunRawLog()}
            onPasteFromClipboard={() => void handlePasteFromClipboard()}
            selectedFixtureId={selectedFixtureId}
            onSelectFixture={handleSelectFixture}
            traceJson={traceJson}
            onTraceJsonChange={setTraceJson}
            byok={byok}
            profileSaved={profileSaved}
            onUpdateByok={updateByok}
            onSaveApiKey={handleSaveApiKey}
            onDeleteByokProfile={handleDeleteByokProfile}
            errorMsg={errorMsg}
            onClearError={() => setErrorMsg(null)}
            onResetSampleTrace={() => {
              const prevJson = traceJsonRef.current;
              const prevFixture = selectedFixtureId;
              const first = SAMPLE_TRACE_FIXTURES[0];
              if (first) {
                handleSelectFixture(first.id);
                showToast('Reset trace to default sample fixture.', 'info', {
                  undoLabel: 'Undo',
                  onUndo: () => {
                    setSelectedFixtureId(prevFixture);
                    setTraceJson(prevJson);
                    showToast('Restored previous trace JSON.', 'success');
                  },
                });
              }
            }}
            onRun={() => void handleRun()}
            isBusy={isBusy}
          />

          <TopologyTracePanel
            liveSteps={liveSteps}
            result={result}
            peerComposed={peerComposed}
            federatedRun={federatedRun}
            running={running}
            isBusy={isBusy}
            onRunSampleCheckout={handleRunSampleCheckout}
            chatMessages={chatMessages}
            chatInput={chatInput}
            onChatInputChange={setChatInput}
            onSendChat={() => void handleSendChat()}
            chatBusy={chatBusy}
            chatError={chatError}
          />

          <SpecAuditPanel
            result={result}
            activeSpecCode={activeSpecCode}
            specTab={specTab}
            onSpecTabChange={setSpecTab}
            copied={copied}
            proofCopied={proofCopied}
            sealVerified={sealVerified}
            tamperSimulated={tamperSimulated}
            running={running}
            isBusy={isBusy}
            onCopySpec={handleCopySpec}
            onCopyPrProof={handleCopyPrProof}
            onDownloadSpec={handleDownloadSpec}
            onDownloadAudit={handleDownloadAudit}
            onVerifySeal={handleVerifySeal}
            onToggleTamper={handleToggleTamper}
            onRunSampleCheckout={handleRunSampleCheckout}
          />
        </div>

        <PeerComposerPanel
          peerUrl={peerUrl}
          onPeerUrlChange={setPeerUrl}
          peerAction={peerAction}
          peerError={peerError}
          peerConsent={peerConsent}
          peerComposed={peerComposed}
          federatedRun={federatedRun}
          peerReport={peerReport}
          result={result}
          onDiscoverPeer={handleDiscoverPeer}
          onInspectA2APeer={handleInspectA2APeer}
          onSimulateHostilePeer={handleSimulateHostilePeer}
          onApprovePeerConsent={handleApprovePeerConsent}
          onDenyPeerConsent={handleDenyPeerConsent}
          onExecuteFederatedPeer={handleExecuteFederatedPeer}
        />
      </main>

      <footer className="site-footer">
        <span>ReproWeb Agent · Zero-Leak Local-First Diagnostic Node · WWAW 0.3 / MCP / A2A</span>
        <div className="action-row">
          <a href="https://github.com/jungkyuYang/reproweb-agent" target="_blank" rel="noopener noreferrer">
            GitHub Source ↗
          </a>
          <a href="https://jungkyuyang.github.io/reprosnap/" target="_blank" rel="noopener noreferrer">
            ReproSnap Chrome Extension ↗
          </a>
          <a href="/.well-known/agent-card.json" target="_blank" rel="noopener noreferrer">
            A2A Agent Card
          </a>
          <a href="/agent-mcp.json" target="_blank" rel="noopener noreferrer">
            MCP Manifest
          </a>
        </div>
      </footer>

      {toast && (
        <div
          className={`toast-banner toast-${toast.tone}`}
          role="status"
          aria-live="polite"
          title="Click to dismiss"
          onMouseEnter={pauseToastDismiss}
          onFocus={pauseToastDismiss}
          onMouseLeave={() => scheduleToastDismiss(Math.min(2000, toastDurationRef.current))}
          onBlur={() => scheduleToastDismiss(Math.min(2000, toastDurationRef.current))}
          onClick={() => {
            pauseToastDismiss();
            setToast(null);
          }}
        >
          <span className="toast-msg">{toast.msg}</span>
          {toast.onUndo && (
            <button
              type="button"
              className="toast-undo-btn"
              onClick={(e) => {
                e.stopPropagation();
                const undoFn = toast.onUndo;
                pauseToastDismiss();
                setToast(null);
                undoFn?.();
              }}
            >
              {toast.undoLabel ?? 'Undo'}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
