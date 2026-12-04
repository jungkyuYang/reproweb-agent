export interface SpecCheckResult {
  pass: boolean;
  checks: Array<{ name: string; pass: boolean; detail: string }>;
}

export function validateOpenAgenticBundle(bundle: {
  manifest: Record<string, unknown>;
  agentCard: Record<string, unknown>;
  network: Record<string, unknown>;
  mcp: Record<string, unknown>;
}): SpecCheckResult {
  const checks: Array<{ name: string; pass: boolean; detail: string }> = [];

  const awpVersion = bundle.manifest.awp_version;
  const networks = bundle.manifest.networks as Record<string, unknown> | undefined;
  checks.push({
    name: 'agent-manifest.json (awp_version & primary network)',
    pass: typeof awpVersion === 'string' && typeof networks?.primary === 'string',
    detail: `awp_version=${String(awpVersion ?? 'missing')}, primary=${String(networks?.primary ?? 'missing')}`,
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
  checks.push({
    name: 'reproweb.network.json (Front-Man & specialist tools)',
    pass: Array.isArray(tools) && tools.length >= 2 && typeof bundle.network.llm_config === 'object',
    detail: `tools=${Array.isArray(tools) ? tools.length : 0}`,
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
