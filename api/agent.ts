import type { ReproTrace } from '../src/core/trace-schema.ts';
import { SAMPLE_TRACE_FIXTURES } from '../src/fixtures/sample-traces.ts';
import { runReproAgentNetwork } from '../src/runtime/agent-runner.ts';
import type { LlmProviderId } from '../src/runtime/byok-router.ts';

export interface MinimalRequest {
  method?: string;
  headers?: Record<string, string | string[] | undefined>;
  body?: unknown;
}

export interface MinimalResponse {
  status(code: number): MinimalResponse;
  setHeader(name: string, value: string): void;
  json(payload: unknown): void;
  end(): void;
}

function readHeader(
  headers: Record<string, string | string[] | undefined> | undefined,
  name: string
): string {
  if (!headers) return '';
  const target = name.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === target) {
      return Array.isArray(v) ? (v[0] ?? '') : (v ?? '');
    }
  }
  return '';
}

export default async function handler(req: MinimalRequest, res: MinimalResponse): Promise<void> {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-LLM-API-Key, X-LLM-Provider, X-LLM-Model');

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  if (req.method === 'GET') {
    res.status(200).json({
      status: 'ok',
      agent: 'ReproWeb Agent',
      protocol: 'Open Agentic Web v0.2 / A2A / MCP',
      endpoints: {
        manifest: '/agent-manifest.json',
        agentCard: '/.well-known/agent-card.json',
        network: '/reproweb.network.json',
        mcp: '/agent-mcp.json',
      },
      sampleFixtureIds: SAMPLE_TRACE_FIXTURES.map((f) => f.id),
    });
    return;
  }

  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed. Use GET or POST.' });
    return;
  }

  const MAX_BODY_BYTES = 100_000;
  const MAX_EVENTS = 200;

  let body: Record<string, unknown>;
  try {
    if (typeof req.body === 'string') {
      if (req.body.length > MAX_BODY_BYTES) {
        res.status(413).json({ error: 'Payload too large (max 100KB).' });
        return;
      }
      body = JSON.parse(req.body) as Record<string, unknown>;
    } else {
      const serialized = JSON.stringify(req.body ?? {});
      if (serialized.length > MAX_BODY_BYTES) {
        res.status(413).json({ error: 'Payload too large (max 100KB).' });
        return;
      }
      body = (req.body ?? {}) as Record<string, unknown>;
    }
  } catch {
    res.status(400).json({ error: 'Malformed JSON body.' });
    return;
  }

  // Support both direct { trace } payloads and JSON-RPC 2.0 / MCP { params: { arguments: { trace } } }
  const rpcId = body.id ?? null;
  const params = (body.params ?? {}) as Record<string, unknown>;
  const rpcArgs = (params.arguments ?? params) as Record<string, unknown>;
  const rawTrace = (body.trace ?? rpcArgs.trace ?? SAMPLE_TRACE_FIXTURES[0]?.trace) as
    | ReproTrace
    | undefined;

  if (!rawTrace || !rawTrace.traceId || !Array.isArray(rawTrace.events)) {
    res.status(400).json({
      error: 'Invalid payload: expected a ReproTrace object with traceId and events[].',
    });
    return;
  }

  if (rawTrace.events.length > MAX_EVENTS) {
    res.status(413).json({
      error: `Too many trace events (max ${MAX_EVENTS}).`,
    });
    return;
  }

  const providerHeader = readHeader(req.headers, 'x-llm-provider') as LlmProviderId | '';
  const apiKey = readHeader(req.headers, 'x-llm-api-key');
  const model = readHeader(req.headers, 'x-llm-model');

  const result = await runReproAgentNetwork(rawTrace, {
    byok: {
      provider: providerHeader || (apiKey ? 'mozilla_otari' : 'sandbox_fallback'),
      model: model || 'deterministic-sandbox-v1',
      apiKey,
    },
  });

  if (body.jsonrpc === '2.0') {
    res.status(200).json({
      jsonrpc: '2.0',
      id: rpcId,
      result,
    });
    return;
  }

  res.status(200).json(result);
}
