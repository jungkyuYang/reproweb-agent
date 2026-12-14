export async function computeAuditSealSha256(payload: {
  traceId: string;
  verdict: string;
  totalRedactions: number;
  generatedSpec: string;
}): Promise<string> {
  const canonical = `${payload.traceId}|${payload.verdict}|${payload.totalRedactions}|${payload.generatedSpec}`;
  const bytes = new TextEncoder().encode(canonical);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}
