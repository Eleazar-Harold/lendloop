# ADR 0003 — Notification channel is an adapter, not a hard dependency

- Status: accepted
- Date: 2026-12-12

## Context

The demo must run without SMTP credentials, but the brief expects real
notifications and a recorded automation trail. Coupling Convex to an email
provider would make the local demo unable to complete a loan, and hardcoding
"sent" in the database would make the trail a lie.

## Decision

- Convex writes an outbox row, signs the payload, and POSTs to n8n. It records
  delivery only when n8n answers 2xx.
- n8n chooses the channel from `NOTIFY_CHANNEL`: `log` writes a structured line
  and continues; `email` sends via an SMTP credential. Both branches sign the
  same write-back.
- The write-back creates a `notifications` row keyed by event id, so the UI can
  say "reminder sent 2 days ago" from data rather than from a stored string.
- Reminder rows are issued by Convex at sweep time with status `issued`; n8n
  flips them to `delivered` or `failed`. An issued reminder that is never
  written back is visible as "stuck" in the admin console.

## Consequences

- The full loop runs with zero third-party accounts (`NOTIFY_CHANNEL=log`).
- Swapping email for SMS or push is a workflow change plus a channel value; the
  schema and the signing contract do not move.
- A silent email failure becomes a visible stuck reminder or incident, never a
  false "delivered".
