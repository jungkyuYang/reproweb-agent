export interface A2APeerReport {
  targetUrl: string;
  compatible: boolean;
  score: number;
  agentName: string;
  protocolVersion: string;
  skillCount: number;
  skills: Array<{ id: string; name: string }>;
  supportsStreaming: boolean;
  supportsByok: boolean;
  warnings: string[];
}

export function inspectAgentCardPayload(
  targetUrl: string,
  payload: Record<string, unknown>
): A2APeerReport {
  const warnings: string[] = [];

  const agentName = typeof payload.name === 'string' && payload.name.trim() ? payload.name : 'Unknown Agent';
  if (agentName === 'Unknown Agent') {
    warnings.push('Missing top-level "name" field.');
  }

  const protocolVersion =
    typeof payload.protocolVersion === 'string'
      ? payload.protocolVersion
      : typeof payload.version === 'string'
        ? payload.version
        : 'unspecified';

  const rawSkills = Array.isArray(payload.skills) ? payload.skills : [];
  const skills = rawSkills
    .filter((s): s is Record<string, unknown> => s !== null && typeof s === 'object')
    .map((s, idx) => ({
      id: typeof s.id === 'string' ? s.id : `skill-${idx + 1}`,
      name: typeof s.name === 'string' ? s.name : 'Unnamed skill',
    }));

  if (skills.length === 0) {
    warnings.push('No A2A "skills" declared.');
  }

  const capabilities = (payload.capabilities ?? {}) as Record<string, unknown>;
  const supportsStreaming = capabilities.streaming === true;

  const securitySchemes = (payload.securitySchemes ?? {}) as Record<string, unknown>;
  const supportsByok = Boolean(securitySchemes.byok_header || securitySchemes.apiKey);
  if (Object.keys(securitySchemes).length === 0) {
    warnings.push('No "securitySchemes" declared.');
  }

  let score = 100;
  if (agentName === 'Unknown Agent') score -= 30;
  if (skills.length === 0) score -= 35;
  if (Object.keys(securitySchemes).length === 0) score -= 20;
  if (!supportsStreaming) score -= 15;
  score = Math.max(0, score);

  return {
    targetUrl,
    compatible: warnings.length === 0 && skills.length > 0,
    score,
    agentName,
    protocolVersion,
    skillCount: skills.length,
    skills,
    supportsStreaming,
    supportsByok,
    warnings,
  };
}

export async function fetchAndInspectA2APeer(originUrl: string): Promise<A2APeerReport> {
  const normalized = originUrl.trim().replace(/\/$/, '');
  const cardUrl = normalized.endsWith('.json')
    ? normalized
    : `${normalized}/.well-known/agent-card.json`;

  const response = await fetch(cardUrl);
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} while fetching ${cardUrl}`);
  }
  const payload = (await response.json()) as Record<string, unknown>;
  return inspectAgentCardPayload(cardUrl, payload);
}
