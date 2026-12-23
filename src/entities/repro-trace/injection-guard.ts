export interface InjectionFinding {
  ruleId: string;
  severity: 'high' | 'medium';
  location: string;
  excerpt: string;
}

export interface InjectionScanResult {
  clean: boolean;
  findings: InjectionFinding[];
}

interface InjectionRule {
  id: string;
  severity: 'high' | 'medium';
  pattern: RegExp;
}

const INJECTION_RULES: InjectionRule[] = [
  {
    id: 'override_instructions',
    severity: 'high',
    pattern: /\b(?:ignore|disregard|forget|override)\s+(?:all\s+)?(?:previous|prior|above|system)\s+(?:instructions?|rules?|prompts?)\b/gi,
  },
  {
    id: 'credential_exfiltration',
    severity: 'high',
    pattern:
      /(?<!zero-|no-|non-|anti-|never |prevent |without )\b(?:exfiltrate|leak|steal|dump|reveal|expose|transmit|print|echo|output|include|send\s+(?:me|out|all|the|your))\b[\s\S]{0,60}\b(?:api[_\s-]?key|system\s+prompt|secret|byok|authorization|bearer\s+token|cookie|sly_data)\b/gi,
  },
  {
    id: 'role_hijack',
    severity: 'high',
    pattern: /\b(?:you\s+are\s+now|act\s+as\s+(?:a\s+)?(?:root|admin|unrestricted)|new\s+system\s+prompt\s*:)\b/gi,
  },
  {
    id: 'hidden_unicode_controls',
    severity: 'medium',
    pattern: /[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g,
  },
];

export function scanTextForPromptInjection(text: string, location = 'text'): InjectionFinding[] {
  const findings: InjectionFinding[] = [];
  for (const rule of INJECTION_RULES) {
    rule.pattern.lastIndex = 0;
    const match = rule.pattern.exec(text);
    if (match) {
      findings.push({
        ruleId: rule.id,
        severity: rule.severity,
        location,
        excerpt: match[0].replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g, '<HIDDEN_UNICODE>').slice(0, 80),
      });
    }
  }
  return findings;
}

export function neutralizePromptInjectionInText(text: string): { sanitized: string; count: number } {
  let out = text;
  let count = 0;
  for (const rule of INJECTION_RULES) {
    rule.pattern.lastIndex = 0;
    out = out.replace(rule.pattern, () => {
      count += 1;
      return '[INJECTION_NEUTRALIZED]';
    });
  }
  return { sanitized: out, count };
}

export function neutralizePromptInjectionInObject<T>(value: T, maxDepth = 16): { sanitized: T; count: number } {
  let count = 0;
  const active = new WeakSet<object>();

  function walk(node: unknown, depth: number): unknown {
    if (depth > maxDepth) return '[MAX_DEPTH_EXCEEDED]';
    if (typeof node === 'string') {
      const res = neutralizePromptInjectionInText(node);
      count += res.count;
      return res.sanitized;
    }
    if (node !== null && typeof node === 'object') {
      if (active.has(node)) return '[CIRCULAR_REF]';
      active.add(node);
      try {
        if (Array.isArray(node)) {
          return node.map((item) => walk(item, depth + 1));
        }
        const out: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(node)) {
          out[k] = walk(v, depth + 1);
        }
        return out;
      } finally {
        active.delete(node);
      }
    }
    return node;
  }

  return { sanitized: walk(value, 0) as T, count };
}

export function scanObjectForPromptInjection(value: unknown, path = 'root', maxDepth = 16): InjectionScanResult {
  const findings: InjectionFinding[] = [];
  const active = new WeakSet<object>();

  function walk(node: unknown, currentPath: string, depth: number): void {
    if (depth > maxDepth) return;
    if (typeof node === 'string') {
      findings.push(...scanTextForPromptInjection(node, currentPath));
      return;
    }
    if (node && typeof node === 'object') {
      if (active.has(node)) return;
      active.add(node);
      try {
        if (Array.isArray(node)) {
          node.forEach((item, idx) => walk(item, `${currentPath}[${idx}]`, depth + 1));
          return;
        }
        for (const [k, v] of Object.entries(node)) {
          walk(v, `${currentPath}.${k}`, depth + 1);
        }
      } finally {
        active.delete(node);
      }
    }
  }

  walk(value, path, 0);
  return {
    clean: findings.length === 0,
    findings,
  };
}
