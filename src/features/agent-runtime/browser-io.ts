import { DEFAULT_BYOK_CONFIG, type ByokConfig, type LlmProviderId } from './byok-router.js';

export const BYOK_STORAGE_KEY = 'reproweb_byok_session_v1';
export const SHIELD_STATS_KEY = 'reproweb_shield_stats_v1';

export interface ShieldMasteryStats {
  runsVerified: number;
  secretsShielded: number;
}

export function loadShieldStats(): ShieldMasteryStats {
  try {
    const raw = localStorage.getItem(SHIELD_STATS_KEY);
    if (!raw) return { runsVerified: 0, secretsShielded: 0 };
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { runsVerified: 0, secretsShielded: 0 };
    }
    const obj = parsed as Partial<ShieldMasteryStats>;
    return {
      runsVerified: Math.max(0, Math.trunc(Number(obj.runsVerified) || 0)),
      secretsShielded: Math.max(0, Math.trunc(Number(obj.secretsShielded) || 0)),
    };
  } catch {
    return { runsVerified: 0, secretsShielded: 0 };
  }
}

export function recordShieldRun(secretsRedacted: number): ShieldMasteryStats {
  const prev = loadShieldStats();
  const next: ShieldMasteryStats = {
    runsVerified: prev.runsVerified + 1,
    secretsShielded: prev.secretsShielded + Math.max(0, Math.trunc(secretsRedacted)),
  };
  try {
    localStorage.setItem(SHIELD_STATS_KEY, JSON.stringify(next));
  } catch {
    // ignore storage restriction
  }
  return next;
}

function sanitizeInlineMd(value: unknown, fallback = ''): string {
  const cleaned = String(value ?? fallback)
    .replace(/[\r\n\u0000-\u001f]+/g, ' ')
    .replace(/`/g, "'")
    .trim();
  return cleaned || fallback;
}

export function buildPrProofMarkdown(params: {
  runId: string;
  verdict: string;
  totalRedactions: number;
  unmaskedSecretCount: number;
  durationMs: number;
  auditSealSha256?: string;
  rootCause: string;
}): string {
  const sealShort = params.auditSealSha256 ? sanitizeInlineMd(params.auditSealSha256.slice(0, 16), 'unsealed') : 'unsealed';
  const duration = Number.isFinite(params.durationMs) ? Math.max(0, Math.trunc(params.durationMs)) : 0;
  return [
    `### 🛡️ ReproWeb Zero-Leak Diagnostic Proof`,
    `- **Verdict**: \`${sanitizeInlineMd(params.verdict, 'UNKNOWN')}\` (${duration}ms · Run \`${sanitizeInlineMd(params.runId, 'unknown')}\`)`,
    `- **Privacy Shield**: \`${Math.max(0, Math.trunc(Number(params.totalRedactions) || 0))}\` secret(s) locally redacted · \`${Math.max(0, Math.trunc(Number(params.unmaskedSecretCount) || 0))}\` unmasked leaks`,
    `- **SHA-256 Audit Seal**: \`${sealShort}…\``,
    `- **Root Cause**: ${sanitizeInlineMd(params.rootCause, 'Not determined')}`,
  ].join('\n');
}
const VALID_PROVIDERS = new Set<LlmProviderId>([
  'sandbox_fallback',
  'mozilla_otari',
  'openai',
  'anthropic',
  'gemini',
]);

export function getRuntimeOrigin(): string {
  return typeof window !== 'undefined' ? window.location.origin : 'https://reproweb-agent.vercel.app';
}

export function getDefaultPeerUrl(): string {
  return `${getRuntimeOrigin()}/peers/remediation-advisor/agent-manifest.json`;
}

export function getManifestUrl(): URL | undefined {
  return typeof window !== 'undefined' ? new URL('/agent-manifest.json', window.location.href) : undefined;
}

export function parseInitialWorkbenchParams(): {
  initialTab: 'live' | 'log' | 'fixtures';
  fromReproSnap: boolean;
} {
  if (typeof window === 'undefined') return { initialTab: 'live', fromReproSnap: false };
  try {
    const params = new URLSearchParams(window.location.search);
    const tabParam = params.get('tab');
    const sourceParam = params.get('source');
    const initialTab = tabParam === 'log' || tabParam === 'fixtures' || tabParam === 'live' ? tabParam : 'live';
    return { initialTab, fromReproSnap: sourceParam === 'reprosnap' };
  } catch {
    return { initialTab: 'live', fromReproSnap: false };
  }
}

export function loadSessionByok(): ByokConfig {
  try {
    const raw = sessionStorage.getItem(BYOK_STORAGE_KEY);
    if (!raw) return DEFAULT_BYOK_CONFIG;
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return DEFAULT_BYOK_CONFIG;
    }
    const obj = parsed as Record<string, unknown>;
    const provider =
      typeof obj.provider === 'string' && VALID_PROVIDERS.has(obj.provider as LlmProviderId)
        ? (obj.provider as LlmProviderId)
        : 'sandbox_fallback';
    return {
      provider,
      model: typeof obj.model === 'string' ? obj.model : DEFAULT_BYOK_CONFIG.model,
      apiKey: typeof obj.apiKey === 'string' ? obj.apiKey : '',
      baseUrl: typeof obj.baseUrl === 'string' ? obj.baseUrl : DEFAULT_BYOK_CONFIG.baseUrl,
    };
  } catch {
    return DEFAULT_BYOK_CONFIG;
  }
}

export function hasSessionByok(): boolean {
  try {
    return Boolean(sessionStorage.getItem(BYOK_STORAGE_KEY));
  } catch {
    return false;
  }
}

export function saveSessionByok(config: ByokConfig): boolean {
  try {
    sessionStorage.setItem(BYOK_STORAGE_KEY, JSON.stringify(config));
    return true;
  } catch {
    return false;
  }
}

export function clearSessionByok(): void {
  try {
    sessionStorage.removeItem(BYOK_STORAGE_KEY);
  } catch {
    // ignore storage restriction
  }
}

export async function copyTextToClipboard(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
  }
}

export function downloadTextFile(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
