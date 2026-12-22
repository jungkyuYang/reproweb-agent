import { validateAndBuildNetworkGraph } from './network-graph.js';

export interface SpecCheckResult {
  pass: boolean;
  networkUrl?: string;
  checks: Array<{ name: string; pass: boolean; detail: string }>;
}

/** Inspect the first advertised network of this site's public WWAW MVP 0.3 bundle. */
export async function inspectPublishedBundle(
  manifestUrl: URL,
  read: typeof fetch = fetch
): Promise<SpecCheckResult> {
  async function json(path: string) {
    const url = new URL(path, manifestUrl);
    if (!['https:', 'http:'].includes(url.protocol)) throw new Error('Invalid publication URL');
    const response = await read(url, { credentials: 'omit' });
    if (!response.ok) throw new Error(`Unavailable publication: ${url.pathname}`);
    return (await response.json()) as Record<string, unknown>;
  }
  const manifest = await json(manifestUrl.href);
  const networks = manifest.networks;
  const path = Array.isArray(networks) ? networks[0]?.hocon : './reproweb.network.json';
  if (typeof path !== 'string' || !path.trim()) throw new Error('Missing primary network path');
  const linksPath = typeof manifest.links_url === 'string' && manifest.links_url.trim()
    ? manifest.links_url
    : './links.json';
  const [network, agentCard, mcp, links] = await Promise.all([
    json(path),
    json('./.well-known/agent-card.json'),
    json('./agent-mcp.json'),
    json(linksPath).catch(() => null),
  ]);
  return {
    ...validateOpenAgenticBundle({ manifest, network, agentCard, mcp, links: links ?? undefined }),
    networkUrl: new URL(path, manifestUrl).href,
  };
}

export function validateOpenAgenticBundle(bundle: {
  manifest: Record<string, unknown>;
  agentCard?: Record<string, unknown>;
  network: Record<string, unknown>;
  mcp?: Record<string, unknown>;
  links?: Record<string, unknown>;
}): SpecCheckResult {
  const checks: Array<{ name: string; pass: boolean; detail: string }> = [];

  const networksRaw = bundle.manifest.networks;
  const primaryNetwork = Array.isArray(networksRaw)
    ? (networksRaw[0] as Record<string, unknown> | undefined)
    : undefined;
  const llmRouter = bundle.manifest.llm_router as Record<string, unknown> | undefined;
  const linking = bundle.manifest.linking as Record<string, unknown> | undefined;
  const exportsArr = Array.isArray(linking?.exports)
    ? (linking.exports as Array<Record<string, unknown>>)
    : [];
  const primaryExport = exportsArr[0];
  const networkName = typeof primaryNetwork?.name === 'string' ? primaryNetwork.name : '';
  const exportUrlOk =
    !primaryExport ||
    (typeof primaryExport.url === 'string' &&
      (!networkName || primaryExport.url.replace(/\/$/, '').endsWith(`/${networkName}`)));

  const hasOfficialNetworks =
    typeof primaryNetwork?.hocon === 'string' &&
    typeof primaryNetwork?.front_man === 'string' &&
    Boolean(primaryNetwork.front_man.trim()) &&
    typeof llmRouter?.byok_router === 'string' &&
    exportUrlOk;

  checks.push({
    name: 'agent-manifest.json (WWAW MVP 0.3 networks, Otari router & peer export URL)',
    pass: hasOfficialNetworks,
    detail: hasOfficialNetworks
      ? `front_man=${String(primaryNetwork?.front_man)}, hocon=${String(primaryNetwork?.hocon)}, router=${String(llmRouter?.byok_router)}`
      : `front_man=${String(primaryNetwork?.front_man ?? 'missing')}, exportUrlOk=${exportUrlOk}`,
  });

  const entry = typeof primaryNetwork?.front_man === 'string' ? primaryNetwork.front_man : undefined;
  const graphAudit = validateAndBuildNetworkGraph(bundle.network, entry);
  checks.push({
    name: 'Published network (WWAW 0.3 function objects, acyclic tools[] graph & sly_data)',
    pass: graphAudit.valid && graphAudit.slyDataProtected,
    detail: graphAudit.valid
      ? `nodes=${graphAudit.reachableCount}, front_man=${String(graphAudit.entryAgent)}, cycles=${graphAudit.hasCycles}, sly_data=${graphAudit.slyDataProtected}`
      : graphAudit.errors.join(' | '),
  });

  if (bundle.links !== undefined) {
    const linkExports = Array.isArray(bundle.links.exports)
      ? (bundle.links.exports as Array<Record<string, unknown>>)
      : [];
    const linksPass =
      bundle.links.protocol === 'nsdeploy-link/v1' &&
      linkExports.some((e) => e.network === networkName && e.front_man === entry);
    checks.push({
      name: 'links.json (WWAW 0.3 peer link directory)',
      pass: linksPass,
      detail: linksPass
        ? `protocol=nsdeploy-link/v1, exports=${linkExports.length}`
        : 'Missing matching nsdeploy-link/v1 export entry',
    });
  }

  if (bundle.mcp !== undefined) {
    const mcpTools = bundle.mcp.tools;
    const mcpServer = bundle.mcp.server as Record<string, unknown> | undefined;
    checks.push({
      name: 'agent-mcp.json (Streamable HTTP MCP tool facade)',
      pass:
        typeof bundle.mcp.mcpVersion === 'string' &&
        mcpServer?.transport === 'streamable-http' &&
        Array.isArray(mcpTools) &&
        mcpTools.length > 0,
      detail: `mcpVersion=${String(bundle.mcp.mcpVersion ?? 'missing')}, tools=${Array.isArray(mcpTools) ? mcpTools.length : 0}`,
    });
  }

  if (bundle.agentCard !== undefined) {
    const skills = bundle.agentCard.skills;
    const securitySchemes = bundle.agentCard.securitySchemes as Record<string, unknown> | undefined;
    checks.push({
      name: '.well-known/agent-card.json (Optional A2A card & BYOK scheme)',
      pass:
        typeof bundle.agentCard.name === 'string' &&
        Array.isArray(skills) &&
        skills.length > 0 &&
        Boolean(securitySchemes && Object.keys(securitySchemes).length > 0),
      detail: `skills=${Array.isArray(skills) ? skills.length : 0}, byok=${Boolean(securitySchemes?.byok_header || securitySchemes?.apiKey)}`,
    });
  }

  return {
    pass: checks.every((c) => c.pass),
    checks,
  };
}
