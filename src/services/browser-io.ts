import { DEFAULT_BYOK_CONFIG, type ByokConfig, type LlmProviderId } from '../runtime/byok-router.js';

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
    const parsed = JSON.parse(raw) as Partial<ShieldMasteryStats>;
    return {
      runsVerified: Math.max(0, Math.trunc(Number(parsed.runsVerified) || 0)),
      secretsShielded: Math.max(0, Math.trunc(Number(parsed.secretsShielded) || 0)),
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

export function buildPrProofMarkdown(params: {
  runId: string;
  verdict: string;
  totalRedactions: number;
  unmaskedSecretCount: number;
  durationMs: number;
  auditSealSha256?: string;
  rootCause: string;
}): string {
  const sealShort = params.auditSealSha256 ? params.auditSealSha256.slice(0, 16) : 'unsealed';
  return [
    `### 🛡️ ReproWeb Zero-Leak Diagnostic Proof`,
    `- **Verdict**: \`${params.verdict}\` (${params.durationMs}ms · Run \`${params.runId}\`)`,
    `- **Privacy Shield**: \`${params.totalRedactions}\` secret(s) locally redacted · \`${params.unmaskedSecretCount}\` unmasked leaks`,
    `- **SHA-256 Audit Seal**: \`${sealShort}…\``,
    `- **Root Cause**: ${params.rootCause}`,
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
    const parsed = JSON.parse(raw) as Partial<ByokConfig>;
    const provider = parsed.provider && VALID_PROVIDERS.has(parsed.provider) ? parsed.provider : 'sandbox_fallback';
    return { ...DEFAULT_BYOK_CONFIG, ...parsed, provider };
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
