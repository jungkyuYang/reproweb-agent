export interface SpecCheckResult {
  pass: boolean;
  networkUrl?: string;
  checks: Array<{ name: string; pass: boolean; detail: string }>;
}

/** Inspect the first advertised network of this site's public demo. */
export async function inspectPublishedBundle(manifestUrl: URL, read: typeof fetch = fetch): Promise<SpecCheckResult> {
  async function json(path: string) {
    const url = new URL(path, manifestUrl);
    if (!['https:', 'http:'].includes(url.protocol)) throw new Error('Invalid publication URL');
    const response = await read(url, { credentials: 'omit' });
    if (!response.ok) throw new Error(`Unavailable publication: ${url.pathname}`);
    return await response.json() as Record<string, unknown>;
  }
  const manifest = await json(manifestUrl.href);
  const networks = manifest.networks;
  const path = Array.isArray(networks) ? networks[0]?.hocon : './reproweb.network.json';
  if (typeof path !== 'string' || !path.trim()) throw new Error('Missing primary network path');
  const [network, agentCard, mcp] = await Promise.all([
    json(path), json('./.well-known/agent-card.json'), json('./agent-mcp.json'),
  ]);
  return { ...validateOpenAgenticBundle({ manifest, network, agentCard, mcp }), networkUrl: new URL(path, manifestUrl).href };
}

export function validateOpenAgenticBundle(bundle: {
  manifest: Record<string, unknown>;
  agentCard: Record<string, unknown>;
  network: Record<string, unknown>;
  mcp: Record<string, unknown>;
}): SpecCheckResult {
  const checks: Array<{ name: string; pass: boolean; detail: string }> = [];

  const networksRaw = bundle.manifest.networks;
  const primaryNetwork = Array.isArray(networksRaw)
    ? (networksRaw[0] as Record<string, unknown> | undefined)
    : undefined;
  const legacyPrimary =
    !Array.isArray(networksRaw) && networksRaw && typeof networksRaw === 'object'
      ? (networksRaw as Record<string, unknown>).primary
      : undefined;
  const llmRouter = bundle.manifest.llm_router as Record<string, unknown> | undefined;
  const hasOfficialNetworks =
    typeof primaryNetwork?.hocon === 'string' && typeof primaryNetwork?.front_man === 'string';
  checks.push({
    name: 'agent-manifest.json (Cognizant MVP networks & Otari router)',
    pass: hasOfficialNetworks || (typeof bundle.manifest.awp_version === 'string' && typeof legacyPrimary === 'string'),
    detail: hasOfficialNetworks
      ? `front_man=${String(primaryNetwork?.front_man)}, hocon=${String(primaryNetwork?.hocon)}, router=${String(llmRouter?.byok_router ?? 'none')}`
      : `awp_version=${String(bundle.manifest.awp_version ?? 'missing')}, primary=${String(legacyPrimary ?? 'missing')}`,
  });

  const skills = bundle.agentCard.skills;
  const securitySchemes = bundle.agentCard.securitySchemes as Record<string, unknown> | undefined;
  checks.push({
    name: '.well-known/agent-card.json (A2A skills & BYOK security)',
    pass:
      typeof bundle.agentCard.name === 'string' &&
      Array.isArray(skills) &&
      skills.length > 0 &&
      Boolean(securitySchemes?.byok_header),
    detail: `skills=${Array.isArray(skills) ? skills.length : 0}, byok=${Boolean(securitySchemes?.byok_header)}`,
  });

  const tools = bundle.network.tools;
  const entry = primaryNetwork?.front_man;
  const entryMatches = Array.isArray(tools) && tools.filter(t => t?.name === entry).length === 1;
  const entryValid = !Array.isArray(networksRaw) || (typeof entry === 'string' && !!entry.trim() && entryMatches);
  checks.push({
    name: 'Published network (Front-Man & specialist tools)',
    pass: Array.isArray(tools) && tools.length >= 2 && !!bundle.network.llm_config && typeof bundle.network.llm_config === 'object' && entryValid,
    detail: `tools=${Array.isArray(tools) ? tools.length : 0}, front_man=${String(entry ?? 'legacy')}, entryValid=${entryValid}`,
  });

  const mcpTools = bundle.mcp.tools;
  checks.push({
    name: 'agent-mcp.json (MCP tool exposure)',
    pass: typeof bundle.mcp.mcpVersion === 'string' && Array.isArray(mcpTools) && mcpTools.length > 0,
    detail: `mcpVersion=${String(bundle.mcp.mcpVersion ?? 'missing')}, tools=${Array.isArray(mcpTools) ? mcpTools.length : 0}`,
  });

  return {
    pass: checks.every((c) => c.pass),
    checks,
  };
}
