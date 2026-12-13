# Production note

LendLoop is built as a take-home demo for one neighbourhood. This note is the
honest gap between that and serving real people.

## What holds up already

- **Authorization is server-side and single-sourced.** Every Convex function
  loads the resource, asks `policy.decide()`, then acts. Hiding a button changes
  nothing; the hostile-case tests call the functions directly.
- **No unsigned automation traffic.** Both directions verify HMAC over raw
  bytes with a 300 s window, a replay table, and a read-before-insert inside a
  serializable mutation as the idempotency authority.
- **Failures surface.** Outbox retries with backoff, dead letters, stuck
  reminders, and error-workflow incidents all appear in `/admin/automation`.
  A dead letter can be requeued from there, and a daily Convex cron opens an
  incident when no overdue sweep has landed in 26 hours — so a stopped n8n is
  visible rather than silent.
- **History is bounded.** A daily cron prunes replay rows after 30 days and
  receipts/incidents after 90. Audit rows are kept on purpose.

## Known limits, in priority order

1. **Availability is a scan over all open bookings.** `availabilityByTool` reads
   every approved/active loan with `endDate >= today` in two indexed scans, then
   groups by tool in memory — so a whole board page costs two queries instead of
   two per listing. Past 1000 open bookings per status the scan truncates and
   each listing on the page falls back to its own point query, which is correct
   but linear again. The next step is a day-bucketed table if open bookings pass
   that mark.
2. **The admin loan list has no date filter.** The board and both admin lists are
   cursor-paginated, so no read returns an unbounded set, but a moderator looking
   at one month still pages through everything with `paginationOpts`. Add a date
   range to `listAllLoans` when the console meets a real year of data.
3. **No rate limiting.** Convex mutations and the public board can be hammered.
   Put rate limits at the edge or in a Convex component; a borrower is capped at
   five open requests, but raw request volume is not.
4. **Reminder sweep uses per-user timezone.** The dedupe key `(loanId, dayKey)` now
   computes `dayKey` from the borrower's local day (looked up from the users'
   `timezone` field, defaulting to UTC). This means neighbours in different time
   zones get their reminder at the right local time, and the idempotency check
   stays correct per borrower. A rolling window replaces the fixed `utcToday()`.
5. **Email is the only real channel**, behind `NOTIFY_CHANNEL=email`. Delivery
   is best-effort inside n8n; a provider with a delivery webhook (Resend,
   Postmark) should report bounces back to `/automation/incidents`.
6. **Audit rows are kept forever, deliberately.** Replay rows, receipts and
   incidents are pruned on a schedule; `auditLog` is not. Decide a retention
   policy with the people who will read it before real moderators use this.
7. **Single n8n instance.** For real volume run n8n in queue mode (Redis +
   workers), put it behind TLS, and do not expose the editor publicly without
   SSO.

## Secrets

- `LENDLOOP_OUTBOUND_SECRET` and `LENDLOOP_INBOUND_SECRET` are different values
  by design. Rotate them one at a time: set the new value in Convex and n8n,
  wait for in-flight retries to drain, then remove the old one.
- Rotate `N8N_ENCRYPTION_KEY` only with n8n's documented re-encryption path;
  losing it makes stored credentials unreadable.
- Clerk secret keys live in the hosting platform's secret store, never in the
  image. `NEXT_PUBLIC_*` values are inlined at build time — that is expected,
  and they must never hold a secret.
- `docker-compose.yml` requires every secret via `${VAR:?}` so a missing value
  fails the boot instead of silently starting with a placeholder.

## Operations

- Health: `GET <deployment>.convex.site/health` returns build sha when
  `BUILD_SHA` is set; the Docker image health-checks `/`.
- Logs: Convex functions emit one JSON line per event (see `convex/lib/log.ts`)
  carrying `event` and `eventId`, so a single notification can be traced across
  Convex, n8n, and the write-back.
- Backups: use Convex's snapshot/export tooling plus a Postgres backup for n8n.
- Cost: the whole demo fits the free tiers. At scale the costs are Convex
  function calls (availability queries dominate) and email volume.

## Deploying

Build the image with the two public values as build args:

```bash
docker build \
  --build-arg NEXT_PUBLIC_CONVEX_URL=https://<deployment>.convex.cloud \
  --build-arg NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=pk_live_... \
  -t lendloop .
```

The runtime container is non-root, listens on `3000`, and serves the Next.js
standalone output. Server-only secrets stay in the platform, not the image.
