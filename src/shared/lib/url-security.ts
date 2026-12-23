export const SERVER_ALLOWED_LLM_HOSTS = new Set<string>([
  'api.otari.ai',
  'eu.api.otari.ai',
  'api.openai.com',
  'api.anthropic.com',
  'generativelanguage.googleapis.com',
]);

function normalizeHost(rawHostname: string): string {
  const lower = rawHostname.trim().toLowerCase().replace(/\.$/, '');
  return lower.startsWith('[') && lower.endsWith(']') ? lower.slice(1, -1) : lower;
}

export function isLoopbackHostname(rawHostname: string): boolean {
  const host = normalizeHost(rawHostname);
  return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host.endsWith('.localhost');
}

export function isBrowserLocalDevRuntime(): boolean {
  if (typeof window === 'undefined' || !window.location?.hostname) return false;
  return isLoopbackHostname(window.location.hostname);
}

export function isBlockedPrivateHost(rawHostname: string, allowLoopback = false): boolean {
  const host = normalizeHost(rawHostname);
  if (!host) return true;

  if (isLoopbackHostname(host)) {
    return !allowLoopback;
  }

  // Block integer / hex / octal single-label or shorthand multi-label IP encodings (e.g. 2130706433, 0x7f000001, 127.1, 0177.0.0.1)
  if (/^(?:0x[0-9a-f]+|0[0-7]+|\d+)$/i.test(host)) {
    return true;
  }
  const labels = host.split('.');
  if (labels.length >= 2 && labels.length <= 4 && labels.every((lbl) => /^(?:0x[0-9a-f]+|\d+)$/i.test(lbl))) {
    // Only allow strict 4-part decimal IPv4 with no leading-zero octal ambiguity
    const strictQuad = labels.length === 4 && labels.every((lbl) => /^(?:0|[1-9]\d{0,2})$/.test(lbl));
    if (!strictQuad) {
      return true;
    }
    const octets = labels.map(Number);
    if (octets.some((o) => o > 255)) {
      return true;
    }
    const a = octets[0] ?? -1;
    const b = octets[1] ?? -1;
    if (a < 0 || b < 0 || a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }

  // Block cloud metadata & internal-only domain suffixes
  if (
    host === 'metadata' ||
    host === 'metadata.google.internal' ||
    host.endsWith('.internal') ||
    host.endsWith('.local') ||
    host.endsWith('.arpa')
  ) {
    return true;
  }

  // IPv6 private, link-local, ULA, unspecified, loopback (incl. expanded 0:0:...:1), or IPv4-mapped literals
  if (host.includes(':')) {
    const compactV6 = host.replace(/^0+(?=[0-9a-f])/gi, '');
    if (
      host === '::' ||
      host === '::1' ||
      /^(?:0+:){6,7}0*1?$/.test(host) ||
      /^::0*1?$/.test(host) ||
      compactV6.startsWith('fe8') ||
      compactV6.startsWith('fe9') ||
      compactV6.startsWith('fea') ||
      compactV6.startsWith('feb') ||
      compactV6.startsWith('fc') ||
      compactV6.startsWith('fd') ||
      host.includes(':ffff:') ||
      host.startsWith('::ffff:') ||
      host.startsWith('0:0:0:0:0:ffff:')
    ) {
      return true;
    }
  }

  return false;
}
