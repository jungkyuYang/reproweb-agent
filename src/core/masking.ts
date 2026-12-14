import type { MaskingFinding, MaskingResult } from './trace-schema.js';

interface SecretRule {
  id: string;
  pattern: RegExp;
  replacement: string;
}

/**
 * Zero-Leak local redaction rules unified with ReproSnap Chrome MV3 sanitizer:
 * covers JWTs, Bearer/Basic auth, URL credentials, OpenAI/Anthropic/Google/Slack/GitHub/AWS/Stripe keys,
 * URL query/hash secrets, JSON secret fields, emails (preserving RFC 2606 redacted@example.invalid), and card numbers.
 */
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
    id: 'basic_auth',
    pattern: /\bBasic\s+[A-Za-z0-9+/=]{8,}\b/gi,
    replacement: 'Basic [REDACTED_TOKEN]',
  },
  {
    id: 'url_credentials',
    pattern: /(https?:\/\/)[^/\s:@]+:[^/\s@]+@/gi,
    replacement: '$1[REDACTED_CREDS]@',
  },
  {
    id: 'provider_api_key',
    pattern:
      /\b(?:sk-(?:proj-|ant-|live-|test-)?[A-Za-z0-9_-]{16,}|(?:pk|rk)_(?:live|test)_[A-Za-z0-9_-]{16,}|AIza[0-9A-Za-z_-]{30,}|xox[baprs]-[A-Za-z0-9-]{10,})\b/g,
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
    id: 'query_or_hash_secret',
    pattern:
      /([?&#](?:token|id_token|access_token|refresh_token|api_?key|secret|password|passwd|auth|session|sid)=)(?!\[REDACTED)[^&#\s]+/gi,
    replacement: '$1[REDACTED_PARAM]',
  },
  {
    id: 'json_secret_field',
    pattern:
      /("(?:password|passwd|secret|token|access_token|refresh_token|apiKey|api_key|authorization)"\s*:\s*")(?!(?:\[REDACTED|Bearer \[REDACTED))[^"]+(")/gi,
    replacement: '$1[REDACTED_SECRET]$2',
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
    output = output.replace(rule.pattern, (...args: unknown[]) => {
      counts.set(rule.id, (counts.get(rule.id) ?? 0) + 1);
      // Support capture group replacements ($1, $2) cleanly
      const g1 = typeof args[1] === 'string' ? args[1] : '';
      const g2 = typeof args[2] === 'string' ? args[2] : '';
      return rule.replacement.replace('$1', g1).replace('$2', g2);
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
      if (/^(authorization|x-api-key|x-goog-api-key|cookie|set-cookie|password|secret)$/i.test(k) && typeof v === 'string') {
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
