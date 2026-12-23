import { SAMPLE_TRACE_FIXTURES } from '../../entities/repro-trace/sample-traces.js';
import {
  DEFAULT_BASE_URLS,
  DEFAULT_MODELS,
  OTARI_PRESET_URLS,
  type ByokConfig,
  type LlmProviderId,
} from '../../features/agent-runtime/byok-router.js';
import { AlertBanner, Panel } from '../../shared/ui/Primitives.tsx';

export interface CaptureByokPanelProps {
  inputTab: 'live' | 'log' | 'fixtures';
  onInputTabChange: (tab: 'live' | 'log' | 'fixtures') => void;
  fromReproSnap: boolean;
  liveStatus: string;
  includeDemoSecret: boolean;
  onIncludeDemoSecretChange: (checked: boolean) => void;
  onLivePayClick: () => void;
  rawBugLog: string;
  onRawBugLogChange: (value: string) => void;
  onParseAndRunRawLog: () => void;
  onPasteFromClipboard: () => void;
  selectedFixtureId: string;
  onSelectFixture: (id: string) => void;
  traceJson: string;
  onTraceJsonChange: (value: string) => void;
  byok: ByokConfig;
  profileSaved: boolean;
  onUpdateByok: (patch: Partial<ByokConfig>) => void;
  onSaveApiKey: (keyOverride?: string) => void;
  onDeleteByokProfile: () => void;
  errorMsg: string | null;
  onClearError: () => void;
  onResetSampleTrace: () => void;
  onRun: () => void;
  isBusy: boolean;
}

export function CaptureByokPanel({
  inputTab,
  onInputTabChange,
  fromReproSnap,
  liveStatus,
  includeDemoSecret,
  onIncludeDemoSecretChange,
  onLivePayClick,
  rawBugLog,
  onRawBugLogChange,
  onParseAndRunRawLog,
  onPasteFromClipboard,
  selectedFixtureId,
  onSelectFixture,
  traceJson,
  onTraceJsonChange,
  byok,
  profileSaved,
  onUpdateByok,
  onSaveApiKey,
  onDeleteByokProfile,
  errorMsg,
  onClearError,
  onResetSampleTrace,
  onRun,
  isBusy,
}: CaptureByokPanelProps) {
  const inputTabIndex = inputTab === 'live' ? 0 : inputTab === 'log' ? 1 : 2;
  return (
    <Panel title="1. Live Bug Capture & BYOK Router" subtitle="Zero-Leak Local First">
      <div
        className="tab-row tab-row-sliding"
        role="tablist"
        aria-label="Bug trace input mode"
        style={{ '--tab-index': inputTabIndex } as React.CSSProperties}
      >
        <span className="tab-indicator" aria-hidden="true" />
        <button
          id="tab-input-live"
          type="button"
          role="tab"
          aria-selected={inputTab === 'live'}
          aria-controls="panel-input-live"
          className={`tab-btn ${inputTab === 'live' ? 'active' : ''}`}
          onClick={() => onInputTabChange('live')}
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
          onClick={() => onInputTabChange('log')}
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
          onClick={() => onInputTabChange('fixtures')}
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
                  onChange={(e) => onIncludeDemoSecretChange(e.target.checked)}
                />
                Inject synthetic demo Bearer header (tests local sly_data redaction)
              </label>
            </div>
            <button
              id="live-pay-btn"
              type="button"
              className="trigger-btn"
              disabled={isBusy}
              onClick={onLivePayClick}
            >
              Pay $49 (Double-Click)
            </button>
          </div>
        </div>
      )}

      {inputTab === 'log' && (
        <div id="panel-input-log" role="tabpanel" aria-labelledby="tab-input-log" className="live-sandbox-box">
          {fromReproSnap && (
            <div className="handoff-hint" role="status" aria-live="polite">
              <span>ReproSnap report is on your clipboard — press Ctrl+V (⌘V) or click below.</span>
              <button type="button" className="ghost-btn" disabled={isBusy} onClick={onPasteFromClipboard}>
                Paste &amp; Run from Clipboard
              </button>
            </div>
          )}
          <label className="field-label" htmlFor="raw-bug-log">
            Or Paste Any Real Stack Trace / Network Error / ReproSnap Markdown (Auto-Parsed + Zero-Leak Redacted)
          </label>
          <textarea
            id="raw-bug-log"
            className="code-input"
            style={{ minHeight: '78px', marginBottom: '8px' }}
            placeholder="e.g. https://shop.example.com/cart #submit-order POST /api/orders 500 TypeError: Cannot read properties of undefined (reading 'id') Bearer sk-proj-1234567890abcdef"
            value={rawBugLog}
            onChange={(e) => onRawBugLogChange(e.target.value)}
            autoFocus={fromReproSnap}
            spellCheck={false}
          />
          <div className="action-row">
            <button type="button" className="ghost-btn" disabled={isBusy} onClick={onParseAndRunRawLog}>
              Parse &amp; Run Real Bug Log
            </button>
            <button
              type="button"
              className="ghost-btn"
              onClick={() =>
                onRawBugLogChange(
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
                onClick={() => onSelectFixture(fx.id)}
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
            onChange={(e) => onTraceJsonChange(e.target.value)}
            spellCheck={false}
          />
        </div>
      )}

      <div className="byok-box">
        <div className="byok-head">
          <strong>BYOK / Mozilla Otari Settings (WWAW 0.3)</strong>
          {(profileSaved || byok.provider !== 'sandbox_fallback' || Boolean(byok.apiKey)) && (
            <button
              type="button"
              className="ghost-btn"
              onClick={onDeleteByokProfile}
            >
              Delete Saved Profile
            </button>
          )}
        </div>
        <p className="muted" style={{ margin: '0 0 8px' }}>
          Stored in sessionStorage only · sent strictly via HTTP headers (never in URLs) · never sent to peer sites.
        </p>
        <div
          className="provider-pills"
          role="radiogroup"
          aria-label="LLM Provider"
        >
          {(
            [
              { id: 'sandbox_fallback', label: 'Sandbox (Free)' },
              { id: 'mozilla_otari', label: 'Mozilla Otari' },
              { id: 'openai', label: 'OpenAI' },
              { id: 'anthropic', label: 'Anthropic' },
              { id: 'gemini', label: 'Gemini' },
            ] as const
          ).map((item) => {
            const active = byok.provider === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="radio"
                aria-checked={active}
                className={`provider-pill ${active ? 'active' : ''}`}
                onClick={() => {
                  onUpdateByok({
                    provider: item.id,
                    model: DEFAULT_MODELS[item.id],
                    apiKey: '',
                    baseUrl: DEFAULT_BASE_URLS[item.id],
                  });
                }}
              >
                {item.label}
              </button>
            );
          })}
        </div>
        {byok.provider === 'sandbox_fallback' ? (
          <p className="sandbox-active-note">
            Active runtime: <code>{byok.model}</code> · 100% local · $0 · no API key required (or paste a BYOK/Otari key below for live LLM tool-calling)
          </p>
        ) : (
          <>
            <input
              type="text"
              className="key-input"
              aria-label="Model ID"
              placeholder="Model (e.g. openai/gpt-4o-mini)"
              value={byok.model}
              onChange={(e) => onUpdateByok({ model: e.target.value })}
            />
            <input
              type="url"
              className="key-input"
              aria-label="Router Base URL"
              placeholder="Router Base URL (e.g. https://api.otari.ai/api/v1)"
              value={byok.baseUrl ?? ''}
              onChange={(e) => onUpdateByok({ baseUrl: e.target.value })}
            />
            {byok.provider === 'mozilla_otari' && (
              <div className="action-row">
                {OTARI_PRESET_URLS.map((preset) => (
                  <button
                    key={preset.url}
                    type="button"
                    className="ghost-btn"
                    onClick={() => onUpdateByok({ baseUrl: preset.url })}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            )}
          </>
        )}
        <div className="key-save-row">
          <input
            type="password"
            className="key-input key-save-input"
            data-agent-check="key"
            aria-label="BYOK API Key"
            placeholder="BYOK API key (Otari otk_…, OpenAI sk-…, Anthropic, Gemini)"
            value={byok.apiKey}
            onChange={(e) => onUpdateByok({ apiKey: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                e.preventDefault();
                onSaveApiKey(e.currentTarget.value);
              }
            }}
          />
          <button
            type="button"
            className="ghost-btn key-save-btn"
            data-agent-check="key-save"
            onClick={() => onSaveApiKey()}
          >
            Save Key
          </button>
        </div>
      </div>

      {errorMsg && (
        <AlertBanner
          actions={
            <>
              {byok.provider !== 'sandbox_fallback' && (
                <button
                  type="button"
                  className="ghost-btn"
                  onClick={() => {
                    onDeleteByokProfile();
                    onClearError();
                  }}
                >
                  Switch to Free Sandbox
                </button>
              )}
              <button
                type="button"
                className="ghost-btn"
                onClick={() => {
                  onResetSampleTrace();
                  onClearError();
                }}
              >
                Reset Sample Trace
              </button>
            </>
          }
        >
          {errorMsg}
        </AlertBanner>
      )}

      <button
        type="button"
        className="run-btn"
        onClick={onRun}
        disabled={isBusy}
        aria-describedby={isBusy ? 'run-disabled-hint' : undefined}
      >
        {isBusy ? 'Running Declarative Network...' : 'Run Declarative Diagnostic Network'}
      </button>
      {isBusy && (
        <p id="run-disabled-hint" className="disabled-reason-hint">
          Diagnostic network is running — controls unlock automatically when the run finishes.
        </p>
      )}
    </Panel>
  );
}
