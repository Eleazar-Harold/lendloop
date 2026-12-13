/**
 * HMAC signing shared by Convex and the n8n Code nodes (see scripts/hmac-parity.mjs).
 * The canonical string is `timestamp + "." + rawBody` over the exact bytes sent or
 * received; never re-serialize JSON before hashing.
 */

const encoder = new TextEncoder();

export const SIGNATURE_HEADER = "x-lendloop-signature";
export const TIMESTAMP_HEADER = "x-lendloop-timestamp";
export const EVENT_ID_HEADER = "x-lendloop-event-id";
export const DEFAULT_TOLERANCE_SEC = 300;

export type VerifyError =
  | "missing_header"
  | "malformed_signature"
  | "stale"
  | "bad_sig";

export type VerifyResult =
  | { ok: true; rawBody: string; eventId: string; timestamp: number }
  | { ok: false; error: VerifyError };

export function canonical(timestamp: string, rawBody: string): string {
  return `${timestamp}.${rawBody}`;
}

export async function sign(
  secret: string,
  timestamp: string,
  rawBody: string,
): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(canonical(timestamp, rawBody)),
  );
  return toHex(new Uint8Array(signature));
}

export async function verifySig(
  secret: string,
  signature: string,
  timestamp: string,
  rawBody: string,
): Promise<boolean> {
  const expected = await sign(secret, timestamp, rawBody);
  return constantTimeEqualHex(expected, stripPrefix(signature));
}

export function isFresh(
  timestamp: number,
  nowMs: number,
  toleranceSec: number = DEFAULT_TOLERANCE_SEC,
): boolean {
  if (!Number.isFinite(timestamp)) return false;
  return Math.abs(nowMs / 1000 - timestamp) <= toleranceSec;
}

/**
 * Verifies signature, freshness and header shape. Replay protection is the
 * caller's job (it owns the database); see claimWebhookEvent in automation.ts.
 * Several secrets are accepted so a rotation needs no downtime: callers pass
 * the current secret first and the previous one second.
 */
export async function verifyRequest(
  req: Request,
  secrets: readonly string[],
  opts: { nowMs?: number; toleranceSec?: number } = {},
): Promise<VerifyResult> {
  const signature = req.headers.get(SIGNATURE_HEADER);
  const timestampRaw = req.headers.get(TIMESTAMP_HEADER);
  const eventId = req.headers.get(EVENT_ID_HEADER);
  if (!signature || !timestampRaw || !eventId) {
    return { ok: false, error: "missing_header" };
  }

  const timestamp = Number(timestampRaw);
  if (!/^\d{1,12}$/.test(timestampRaw)) {
    return { ok: false, error: "stale" };
  }

  const hex = stripPrefix(signature);
  if (!/^[0-9a-f]{64}$/i.test(hex)) {
    return { ok: false, error: "malformed_signature" };
  }

  const rawBody = await req.text();
  if (
    !isFresh(timestamp, opts.nowMs ?? Date.now(), opts.toleranceSec)
  ) {
    return { ok: false, error: "stale" };
  }

  for (const secret of secrets) {
    if (await verifySig(secret, hex, timestampRaw, rawBody)) {
      return { ok: true, rawBody, eventId, timestamp };
    }
  }
  return { ok: false, error: "bad_sig" };
}

function stripPrefix(signature: string): string {
  return signature.startsWith("v1=") ? signature.slice(3) : signature;
}

function toHex(bytes: Uint8Array): string {
  let out = "";
  for (const byte of bytes) out += byte.toString(16).padStart(2, "0");
  return out;
}

/** Both callers pass 64-char lowercase hex, so the loop length is fixed. */
function constantTimeEqualHex(a: string, b: string): boolean {
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}
