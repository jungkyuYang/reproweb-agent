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

  // Block integer / hex / octal single-label IP encodings (e.g. 2130706433, 0x7f000001)
  if (/^(?:0x[0-9a-f]+|0[0-7]+|\d+)$/i.test(host)) {
    return true;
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

  // IPv4 dotted quad checks (loopback, RFC1918, link-local, CGNAT, unspecified)
  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const [a, b] = [Number(ipv4Match[1]), Number(ipv4Match[2])];
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }

  // IPv6 private, link-local, ULA, unspecified, or IPv4-mapped literals
  if (host.includes(':')) {
    if (
      host === '::' ||
      host === '::1' ||
      host.startsWith('fe8') ||
      host.startsWith('fe9') ||
      host.startsWith('fea') ||
      host.startsWith('feb') ||
      host.startsWith('fc') ||
      host.startsWith('fd') ||
      host.startsWith('::ffff:') ||
      host.startsWith('0:0:0:0:0:ffff:')
    ) {
      return true;
    }
  }

  return false;
}
