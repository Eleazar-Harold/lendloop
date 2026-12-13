# ADR 0002 — HMAC over raw bytes, two directional secrets, database-backed replay

- Status: accepted
- Date: 2026-12-12

## Context

Convex and n8n exchange notifications in both directions. The brief requires
signed payloads verified in both directions, secrets only in env or n8n
credentials, and idempotent write-backs. A body can be re-encoded by any HTTP
client, so signing a parsed object invites false rejections or, worse, a
verifier that re-serialises attacker-controlled data.

## Decision

- Canonical string is `timestamp + "." + rawBody`, HMAC-SHA256, header
  `x-lendloop-signature: v1=<hex>`.
- Both sides hash the **exact bytes** sent or received. Tests prove that
  re-indenting a valid JSON body invalidates the signature.
- Two independent secrets: `LENDLOOP_OUTBOUND_SECRET` (Convex → n8n) and
  `LENDLOOP_INBOUND_SECRET` (n8n → Convex). Compromise of one direction does not
  grant the other.
- Timestamps outside a 300 s window are rejected.
- Replay protection is a `webhookEvents` table with one row per `eventId`,
  claimed by a read-then-insert inside a serializable mutation,
  claimed before any work. Write-backs that are naturally idempotent
  (reminders, notifications) dedupe on their business key and return
  `200 {duplicate:true}` so retries converge instead of erroring.
- Comparison is length-fixed and branch-free over the 64 hex characters.

`test-vectors/hmac.json` is the contract; `scripts/hmac-parity.mjs` executes the
shipped n8n Code nodes and compares them with Node's crypto and with
`convex/lib/hmac.ts`.

## Consequences

- A proxy that rewrites whitespace breaks signatures — by design, and it is
  documented in the README.
- n8n needs `NODE_FUNCTION_ALLOW_BUILTIN=crypto` and env access enabled; both are
  set in `docker-compose.yml` and called out as deliberate.
- Replay rows need pruning; see the production note.
