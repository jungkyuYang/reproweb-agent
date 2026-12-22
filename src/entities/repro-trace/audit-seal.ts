export interface AuditSealPayload {
  traceId: string;
  verdict: string;
  totalRedactions: number;
  generatedSpec: string;
}

export async function computeAuditSealSha256(payload: AuditSealPayload): Promise<string> {
  const canonical = `${payload.traceId}|${payload.verdict}|${payload.totalRedactions}|${payload.generatedSpec}`;
  const bytes = new TextEncoder().encode(canonical);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function applySimulatedTamper(specCode: string): string {
  return specCode.includes('expect(observedCalls).toBe(1);')
    ? specCode.replace(
        'expect(observedCalls).toBe(1);',
        'expect(observedCalls).toBe(999); // TAMPERED BY SIMULATED ATTACKER'
      )
    : `${specCode}\n// TAMPERED LINE INJECTED AFTER GATEKEEPER SEAL`;
}

export async function verifyAuditSealSha256(
  payload: AuditSealPayload & { auditSealSha256: string }
): Promise<{ valid: boolean; expected: string; provided: string }> {
  const expected = await computeAuditSealSha256(payload);
  const provided = payload.auditSealSha256.trim().toLowerCase();
  return {
    valid: expected === provided,
    expected,
    provided,
  };
}
