/**
 * Webhook event ids only need uniqueness, not secrecy; 128 random bits is plenty.
 * `crypto.getRandomValues` is available in the Convex runtime and in convex-test.
 */
export function randomEventId(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let out = "";
  for (const byte of bytes) out += byte.toString(16).padStart(2, "0");
  return out;
}

/** UTC day key (YYYY-MM-DD). Single timezone keeps reminder idempotency honest. */
export function utcToday(now: number = Date.now()): string {
  return new Date(now).toISOString().slice(0, 10);
}
