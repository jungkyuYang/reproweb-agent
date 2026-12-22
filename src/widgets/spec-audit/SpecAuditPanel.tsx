import { memo } from 'react';
import type { AgentRunResult } from '../../features/agent-runtime/agent-runner.js';
import { AlertBanner, CodeBlock, EmptyState, Panel } from '../../shared/ui/Primitives.tsx';

export interface SpecAuditPanelProps {
  result: AgentRunResult | null;
  activeSpecCode: string;
  specTab: 'final' | 'draft';
  onSpecTabChange: (tab: 'final' | 'draft') => void;
  copied: boolean;
  proofCopied: boolean;
  sealVerified: 'idle' | 'valid' | 'tampered';
  tamperSimulated: boolean;
  running: boolean;
  isBusy: boolean;
  onCopySpec: () => void;
  onCopyPrProof: () => void;
  onDownloadSpec: () => void;
  onDownloadAudit: () => void;
  onVerifySeal: () => void;
  onToggleTamper: () => void;
  onRunSampleCheckout: () => void;
}

export const SpecAuditPanel = memo(function SpecAuditPanel({
  result,
  activeSpecCode,
  specTab,
  onSpecTabChange,
  copied,
  proofCopied,
  sealVerified,
  tamperSimulated,
  running,
  isBusy,
  onCopySpec,
  onCopyPrProof,
  onDownloadSpec,
  onDownloadAudit,
  onVerifySeal,
  onToggleTamper,
  onRunSampleCheckout,
}: SpecAuditPanelProps) {
  return (
    <Panel
      title="3. Verified Playwright Spec & Audit"
      headerRight={
        <div className="action-row">
          <button
            type="button"
            className="ghost-btn"
            disabled={!activeSpecCode || tamperSimulated}
            title={tamperSimulated ? 'Restore authentic spec before copying' : undefined}
            onClick={onCopySpec}
          >
            {tamperSimulated ? 'Copy Blocked' : copied ? 'Copied!' : 'Copy .spec.ts'}
          </button>
          <button
            type="button"
            className="ghost-btn"
            disabled={!result || tamperSimulated}
            title={
              tamperSimulated
                ? 'Restore authentic spec before copying PR proof'
                : 'Copy a GitHub PR / Linear verification badge with SHA-256 seal and redaction proof'
            }
            onClick={onCopyPrProof}
          >
            {tamperSimulated ? 'Proof Blocked' : proofCopied ? 'PR Proof Copied!' : 'Copy PR Proof'}
          </button>
          <button
            type="button"
            className="ghost-btn"
            disabled={!activeSpecCode || tamperSimulated}
            title={tamperSimulated ? 'Restore authentic spec before downloading' : undefined}
            onClick={onDownloadSpec}
          >
            {tamperSimulated ? 'Download Blocked (Tampered)' : 'Download .spec.ts'}
          </button>
          <button type="button" className="ghost-btn" disabled={!result} onClick={onDownloadAudit}>
            Export Audit JSON
          </button>
        </div>
      }
    >
      {result?.auditRun.generatedSpec ? (
        <>
          <div className="summary-strip">
            <span>Secrets Redacted: {result.auditRun.totalRedactions}</span>
            <span>Rounds: {result.adversarialRounds}</span>
            <span>Unmasked Leaks: {result.auditRun.unmaskedSecretCount}</span>
            <span>{result.durationMs}ms</span>
          </div>
          {result.auditRun.auditSealSha256 && (
            <div className="seal-row">
              <p className="muted seal-hash">SHA-256 Audit Seal: {result.auditRun.auditSealSha256}</p>
              <button type="button" className="ghost-btn" onClick={onVerifySeal}>
                {sealVerified === 'valid'
                  ? 'Seal Verified ✓'
                  : sealVerified === 'tampered'
                    ? 'Seal Mismatch! (Tamper Detected)'
                    : 'Verify Seal'}
              </button>
              <button
                type="button"
                className={`ghost-btn ${tamperSimulated ? 'btn-danger-active' : ''}`}
                onClick={onToggleTamper}
              >
                {tamperSimulated ? 'Restore Authentic Spec' : 'Simulate 1-Line Tamper'}
              </button>
            </div>
          )}
          {sealVerified === 'tampered' && (
            <AlertBanner>
              SHA-256 Audit Seal Mismatch: 1-line tampering detected in Playwright spec! Restore authentic spec to
              re-verify cryptographic integrity.
            </AlertBanner>
          )}
          {result.adversarialRounds > 1 && (
            <div className="tab-row" role="tablist" aria-label="Playwright spec revision">
              <button
                type="button"
                role="tab"
                aria-selected={specTab === 'final'}
                className={`tab-btn ${specTab === 'final' ? 'active' : ''}`}
                onClick={() => onSpecTabChange('final')}
              >
                Round 2 · Self-Corrected
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={specTab === 'draft'}
                className={`tab-btn ${specTab === 'draft' ? 'active' : ''}`}
                onClick={() => onSpecTabChange('draft')}
              >
                Round 1 · Initial Candidate
              </button>
            </div>
          )}
          <CodeBlock code={activeSpecCode} />
        </>
      ) : running ? (
        <EmptyState variant="loading">
          Synthesizing Playwright .spec.ts and computing SHA-256 audit seal…
        </EmptyState>
      ) : (
        <EmptyState
          action={
            <button type="button" className="ghost-btn" disabled={isBusy} onClick={onRunSampleCheckout}>
              Run Sample Checkout Race
            </button>
          }
        >
          Gatekeeper-verified Playwright test code, SHA-256 audit seal, and exportable AuditRun JSON will appear here.
        </EmptyState>
      )}
    </Panel>
  );
});
