import type { MaskingFinding, MaskingResult } from './trace-schema.js';

interface SecretRule {
  id: string;
  pattern: RegExp;
  replacement: string;
}

const SECRET_RULES: SecretRule[] = [
  {
    id: 'jwt_token',
    pattern: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g,
    replacement: '[REDACTED_JWT]',
  },
  {
    id: 'bearer_token',
    pattern: /\bBearer\s+[A-Za-z0-9._~+/=-]{12,}\b/gi,
    replacement: 'Bearer [REDACTED_TOKEN]',
  },
  {
    id: 'openai_or_anthropic_key',
    pattern: /\b(?:sk-(?:proj-|ant-)?[A-Za-z0-9_-]{16,})\b/g,
    replacement: '[REDACTED_API_KEY]',
  },
  {
    id: 'github_pat',
    pattern: /\b(?:ghp|gho|ghu|ghs|github_pat)_[A-Za-z0-9_]{16,}\b/g,
    replacement: '[REDACTED_GH_TOKEN]',
  },
  {
    id: 'aws_access_key',
    pattern: /\bAKIA[0-9A-Z]{16}\b/g,
    replacement: '[REDACTED_AWS_KEY]',
  },
  {
    id: 'email_address',
    pattern: /\b(?!redacted@example\.invalid\b)[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/gi,
    replacement: '[REDACTED_EMAIL]',
  },
  {
    id: 'card_number',
    pattern: /\b(?:\d{4}[-\s]?){3}\d{4}\b/g,
    replacement: '[REDACTED_CARD]',
  },
];

function redactString(input: string, counts: Map<string, number>): string {
  let output = input;
  for (const rule of SECRET_RULES) {
    output = output.replace(rule.pattern, () => {
      counts.set(rule.id, (counts.get(rule.id) ?? 0) + 1);
      return rule.replacement;
    });
  }
  return output;
}

function walkAndMask(value: unknown, counts: Map<string, number>): unknown {
  if (typeof value === 'string') {
    return redactString(value, counts);
  }
  if (Array.isArray(value)) {
    return value.map((item) => walkAndMask(item, counts));
  }
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      if (/^(authorization|x-api-key|cookie|set-cookie|password|secret)$/i.test(k) && typeof v === 'string') {
        counts.set('sensitive_header_field', (counts.get('sensitive_header_field') ?? 0) + 1);
        out[k] = '[REDACTED_HEADER]';
      } else {
        out[k] = walkAndMask(v, counts);
      }
    }
    return out;
  }
  return value;
}

export function maskSecrets<T>(input: T): MaskingResult<T> {
  const counts = new Map<string, number>();
  const masked = walkAndMask(input, counts) as T;
  const findings: MaskingFinding[] = [...counts.entries()].map(([ruleId, count]) => ({
    ruleId,
    count,
  }));
  const totalRedactions = findings.reduce((acc, item) => acc + item.count, 0);
  return { masked, totalRedactions, findings };
}

export function scanForUnmaskedSecrets(text: string): MaskingFinding[] {
  const { findings } = maskSecrets(text);
  return findings;
}
