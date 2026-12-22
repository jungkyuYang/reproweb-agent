export interface NetworkToolAllow {
  to_downstream?: { sly_data?: string[] };
  from_downstream?: { sly_data?: string[] };
  reads_sly_data?: string[];
  writes_sly_data?: string[];
}

export interface NetworkToolDefinition {
  name: string;
  function: {
    description: string;
    parameters?: Record<string, unknown>;
  };
  instructions?: string;
  tools?: string[];
  allow?: NetworkToolAllow;
}

export interface ParsedAgentNetwork {
  name: string;
  frontMan: string;
  llmConfig: {
    class?: string;
    model_name: string;
    temperature?: number;
  };
  bounds: {
    maxSteps: number;
    maxDepth: number;
    timeoutMs: number;
  };
  nodes: Map<string, NetworkToolDefinition>;
  edges: Map<string, string[]>;
  executionOrder: string[];
}

export interface NetworkGraphValidation {
  valid: boolean;
  errors: string[];
  hasCycles: boolean;
  entryAgent: string | null;
  reachableCount: number;
  slyDataProtected: boolean;
  graph?: ParsedAgentNetwork;
}

export function validateAndBuildNetworkGraph(
  networkPayload: Record<string, unknown>,
  expectedFrontMan?: string
): NetworkGraphValidation {
  const errors: string[] = [];
  const rawTools = networkPayload.tools;

  if (!Array.isArray(rawTools) || rawTools.length === 0) {
    return {
      valid: false,
      errors: ['Network must declare a non-empty "tools" array.'],
      hasCycles: false,
      entryAgent: null,
      reachableCount: 0,
      slyDataProtected: false,
    };
  }

  const llmConfigRaw = networkPayload.llm_config as Record<string, unknown> | undefined;
  const modelName =
    llmConfigRaw && typeof llmConfigRaw.model_name === 'string' ? llmConfigRaw.model_name.trim() : '';
  if (!llmConfigRaw || typeof llmConfigRaw !== 'object' || !modelName || modelName === 'auto-byok-or-sandbox') {
    errors.push('Invalid llm_config: must be an object with a real catalog model_name.');
  }

  const nodes = new Map<string, NetworkToolDefinition>();
  const edges = new Map<string, string[]>();

  for (let i = 0; i < rawTools.length; i += 1) {
    const item = rawTools[i] as Record<string, unknown> | undefined;
    if (!item || typeof item !== 'object') {
      errors.push(`Tool at index ${i} is not an object.`);
      continue;
    }
    const name = typeof item.name === 'string' ? item.name.trim() : '';
    if (!name) {
      errors.push(`Tool at index ${i} is missing a string "name".`);
      continue;
    }
    if (nodes.has(name)) {
      errors.push(`Duplicate tool name "${name}" in network.`);
      continue;
    }

    // WWAW MVP 0.3 / Neuro SAN requirement: "function" MUST be an object with description/parameters
    const fn = item.function as Record<string, unknown> | undefined;
    if (!fn || typeof fn !== 'object' || Array.isArray(fn) || typeof fn.description !== 'string' || !fn.description.trim()) {
      errors.push(`Tool "${name}" must define "function" as an object with a non-empty "description" (WWAW MVP 0.3).`);
    }

    const childTools = Array.isArray(item.tools)
      ? item.tools.filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
      : [];

    nodes.set(name, {
      name,
      function: {
        description: fn && typeof fn.description === 'string' ? fn.description : '',
        parameters:
          fn && fn.parameters && typeof fn.parameters === 'object'
            ? (fn.parameters as Record<string, unknown>)
            : undefined,
      },
      instructions: typeof item.instructions === 'string' ? item.instructions : undefined,
      tools: childTools,
      allow: item.allow && typeof item.allow === 'object' ? (item.allow as NetworkToolAllow) : undefined,
    });
    edges.set(name, childTools);
  }

  const firstToolName = nodes.keys().next().value ?? null;
  const entryAgent = expectedFrontMan ? (nodes.has(expectedFrontMan) ? expectedFrontMan : null) : firstToolName;

  if (!entryAgent) {
    errors.push(
      expectedFrontMan
        ? `Entry front_man "${expectedFrontMan}" not found in network tools.`
        : 'Unable to determine entry front_man agent.'
    );
  }

  // Verify edges target known tools, grounded website_* site actions, or external URLs/MCP references
  for (const [parent, children] of edges.entries()) {
    for (const child of children) {
      const isExternalRef =
        child.startsWith('http://') ||
        child.startsWith('https://') ||
        child.startsWith('/') ||
        child.startsWith('website_');
      if (!isExternalRef && !nodes.has(child)) {
        errors.push(`Tool "${parent}" references unknown downstream tool "${child}".`);
      }
    }
  }

  if (entryAgent && nodes.size > 1) {
    const entryChildren = edges.get(entryAgent) ?? [];
    if (entryChildren.length === 0) {
      errors.push(`Entry agent "${entryAgent}" declares no downstream "tools" edges (disconnected graph).`);
    }
  }

  const maxSteps =
    typeof networkPayload.max_steps === 'number' && networkPayload.max_steps > 0
      ? Math.min(networkPayload.max_steps, 25)
      : 8;
  const maxDepth =
    typeof networkPayload.max_depth === 'number' && networkPayload.max_depth > 0
      ? Math.min(networkPayload.max_depth, 8)
      : 3;
  const timeoutMs =
    typeof networkPayload.timeout_ms === 'number' && networkPayload.timeout_ms > 0
      ? Math.min(networkPayload.timeout_ms, 60000)
      : 15000;

  // DFS cycle detection + topological execution order from entryAgent with max_depth bound
  let hasCycles = false;
  let exceededDepth = false;
  const visited = new Set<string>();
  const inStack = new Set<string>();
  const executionOrder: string[] = [];

  function dfs(nodeName: string, depth: number): void {
    if (inStack.has(nodeName)) {
      hasCycles = true;
      return;
    }
    if (depth > maxDepth) {
      exceededDepth = true;
      return;
    }
    if (visited.has(nodeName)) return;
    visited.add(nodeName);
    inStack.add(nodeName);
    executionOrder.push(nodeName);

    for (const child of edges.get(nodeName) ?? []) {
      if (nodes.has(child)) {
        dfs(child, depth + 1);
      }
    }
    inStack.delete(nodeName);
  }

  if (entryAgent) {
    dfs(entryAgent, 0);
  }
  if (hasCycles) {
    errors.push('Cycle detected in agent tool graph; bounded acyclic routing is required.');
  }
  if (exceededDepth) {
    errors.push(`Agent tool graph exceeds declared max_depth (${maxDepth}).`);
  }

  // Check sly_data isolation policy presence
  const slyDataProtected = [...nodes.values()].some(
    (n) =>
      Boolean(n.allow?.to_downstream?.sly_data) ||
      Boolean(n.allow?.reads_sly_data) ||
      Boolean(n.allow?.from_downstream?.sly_data)
  );

  const meta = (networkPayload.metadata ?? {}) as Record<string, unknown>;
  const name = typeof meta.name === 'string' && meta.name.trim() ? meta.name.trim() : 'unnamed-network';

  return {
    valid: errors.length === 0,
    errors,
    hasCycles,
    entryAgent,
    reachableCount: visited.size,
    slyDataProtected,
    graph:
      entryAgent && errors.length === 0
        ? {
            name,
            frontMan: entryAgent,
            llmConfig: {
              class: typeof llmConfigRaw?.class === 'string' ? llmConfigRaw.class : undefined,
              model_name: modelName,
              temperature: typeof llmConfigRaw?.temperature === 'number' ? llmConfigRaw.temperature : 0.1,
            },
            bounds: { maxSteps, maxDepth, timeoutMs },
            nodes,
            edges,
            executionOrder,
          }
        : undefined,
  };
}

export class SlyDataVault {
  private readonly store = new Map<string, unknown>();

  set(key: string, value: unknown): void {
    this.store.set(key, value);
  }

  has(key: string): boolean {
    return this.store.has(key);
  }

  readForAgent(
    agent: NetworkToolDefinition,
    key: string
  ): { allowed: boolean; value?: unknown; reason: string } {
    const allowedKeys = agent.allow?.reads_sly_data ?? [];
    if (!allowedKeys.includes(key)) {
      return {
        allowed: false,
        reason: `sly_data key "${key}" is blocked for "${agent.name}" (not listed in allow.reads_sly_data).`,
      };
    }
    return {
      allowed: true,
      value: this.store.get(key),
      reason: `sly_data key "${key}" granted to "${agent.name}" per declarative allow policy.`,
    };
  }
}
