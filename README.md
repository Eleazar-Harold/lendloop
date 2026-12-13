# LendLoop

A neighbourhood tool-lending board where the automation is as trustworthy as the
app: **Next.js (App Router) + Clerk + Convex + n8n, TypeScript end to end**.

Neighbours list tools, request dates, and the owner approves or declines. Every
state change leaves Convex as an **HMAC-signed webhook**; n8n verifies it, sends
the notification, and **signs a write-back** that Convex verifies again. Overdue
loans produce one reminder per loan per day, and every failure is recorded as an
incident rather than swallowed.

- Public board: `/`
- Borrower/lender dashboard: `/dashboard`
- Admin console: `/admin`
- Automation and incident console: `/admin/automation`

---

## Stack and why

| Piece | Role | Why this one |
| --- | --- | --- |
| **Next.js 16 (App Router)** | UI, server rendering, route protection | Required stack; server components keep the board fast and indexable |
| **Clerk** | Identity | Required stack; JWTs are validated by Convex, so no session code is written here |
| **Convex** | Data, authorization, scheduler, HTTP endpoints | Every mutation is a transaction and every rule is enforced server-side, next to the data |
| **n8n** | Notification fan-out, reminder sweep, error workflow | Required stack; the workflow JSON is versioned and unit-checked in this repo |
| **TypeScript** | Everywhere | One language across app, backend functions, scripts |

### Architecture in one diagram

```
Browser ──► Next.js ──► Convex (queries/mutations, RBAC in policy.ts)
                │              │
                │              ├─ outbox row + scheduler
                │              ▼
                │        signed POST ──► n8n notify workflow ──► email or log
                │                                  │
                │                                  └─ signed POST ──► /automation/notifications
                │
n8n cron ──► signed GET /automation/overdue ──► Convex issues reminder rows
                │                                  │
                └─ signed POST /automation/reminders ──► mark delivered
```

Authorization is decided in one pure function (`convex/lib/policy.ts`) and
asserted inside every Convex function, so the UI can be bypassed without
weakening anything.

---

## Quick start

Prerequisites: Node 22+, pnpm 12 (via `corepack enable`), Docker (for n8n), and
a free [Convex](https://convex.dev) account plus a [Clerk](https://clerk.com)
application.

```bash
git clone https://github.com/Eleazar-Harold/lendloop.git
cd lendloop
pnpm install
cp .env.example .env.local
```

### 1. Convex

```bash
pnpm convex:dev
```

The first run is interactive: log in, create a dev deployment, and let the CLI
write `CONVEX_DEPLOYMENT`, `NEXT_PUBLIC_CONVEX_URL` and
`NEXT_PUBLIC_CONVEX_SITE_URL` into `.env.local`. Keep the process running while
you work. The site URL (`https://<deployment>.convex.site`) is the base n8n
calls back into.

Set the server-side variables on the deployment (not in the repo):

```bash
pnpm exec convex env set LENDLOOP_INBOUND_SECRET "$(openssl rand -hex 32)"
pnpm exec convex env set LENDLOOP_OUTBOUND_SECRET "$(openssl rand -hex 32)"
pnpm exec convex env set LENDLOOP_ADMIN_EMAILS "you@example.com"
pnpm exec convex env set NOTIFY_CHANNEL log
```

Seed demo data (idempotent):

```bash
pnpm seed
```

### 2. Clerk

In the Clerk dashboard create an application, enable the **Convex**
integration, then copy into `.env.local`:

- `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`
- `CLERK_SECRET_KEY`
- `CLERK_JWT_ISSUER_DOMAIN` (also `pnpm exec convex env set CLERK_JWT_ISSUER_DOMAIN <value>`)

The first account whose email is in `LENDLOOP_ADMIN_EMAILS` is promoted to
admin on first sign-in. Everyone else is a regular neighbour.

### 3. Run

```bash
pnpm dev          # http://localhost:3000
```

Without Clerk keys the public board still renders and the dashboard shows a
configuration notice; without a Convex URL the whole app shows setup steps
instead of crashing at build time.

### 4. n8n

```bash
cp .env.example .env    # compose reads .env, not .env.local
# fill DB_POSTGRESDB_PASSWORD, N8N_ENCRYPTION_KEY, LENDLOOP_INBOUND_SECRET,
# LENDLOOP_CONVEX_SITE_URL (https://<deployment>.convex.site), NOTIFY_CHANNEL
docker compose up -d
open http://localhost:5678
```

Import the three workflows from `n8n/` (Workflows → Import from File), then:

1. Activate **LendLoop — notify on loan events** and **LendLoop — overdue reminders**.
2. Leave **LendLoop — error handler** active; the other two reference it by id.
3. If `NOTIFY_CHANNEL=email`, create an **SMTP** credential named `LendLoop SMTP`
   and attach it to the two email nodes.
4. Point Convex at n8n:
   `pnpm exec convex env set N8N_WEBHOOK_URL http://localhost:5678/webhook/lendloop/notify`
   (use a public URL when n8n is not on the same host as the Convex runtime).

`N8N_BLOCK_ENV_ACCESS_IN_NODE=false` and `NODE_FUNCTION_ALLOW_BUILTIN=crypto` are
set in `docker-compose.yml`; the Code nodes need both. The Compose file reads
secrets from the environment, so no secret is ever committed or exported in a
workflow JSON. It also publishes n8n on `127.0.0.1` only — the editor has no
built-in auth and a Code node can read `$env`, so never bind it to a network
interface.

---

## The automation contract

### Wire format

Headers on every call in both directions:

| Header | Meaning |
| --- | --- |
| `x-lendloop-timestamp` | Unix seconds; rejected outside a 300 s window |
| `x-lendloop-event-id` | Unique per event; replay key |
| `x-lendloop-signature` | `v1=<hex HMAC-SHA256>` |

Canonical string: `timestamp + "." + rawBody`, hashed over the **exact bytes**
sent or received. Never re-serialise JSON before hashing — the tests prove that
re-indenting a valid body invalidates the signature.

Two separate secrets, one per direction:

- `LENDLOOP_OUTBOUND_SECRET` — Convex signs, n8n verifies.
- `LENDLOOP_INBOUND_SECRET` — n8n signs, Convex verifies.

`test-vectors/hmac.json` pins the algorithm. `pnpm verify:hmac` re-computes that
vector with Node's crypto **and executes the shipped n8n Code nodes** to prove
the workflow signer and verifier agree with `convex/lib/hmac.ts`.

### Idempotency

| Path | Authority | Retry answer |
| --- | --- | --- |
| Outbox delivery to n8n | row status `delivered\|dead`, `attempts` | scheduler retries 0 s → 30 s → 5 min, then `dead` |
| `GET /automation/overdue` | `webhookEvents` replay table | second call → `409 {error:"replayed"}` |
| `POST /automation/reminders` | one reminder row per `(loanId, dayKey)`, read before insert | second call → `200 {duplicate:true}` |
| `POST /automation/notifications` | one receipt per `eventId` | second call → `200 {duplicate:true}` |
| `POST /automation/incidents` | replay table + `(workflow, eventId)` | second call → `409`, row not duplicated |

Reminder rows are **issued by Convex before n8n sends anything**, so a retry
crossing midnight cannot mint a second key. The row, not application logic, is
the last word on duplicates: the existence check and the insert run in one
serializable Convex mutation, so two concurrent callers cannot both create it.
(Convex has no `UNIQUE` constraint; serializability is what makes the check
authoritative.)

### Failure handling

Every non-2xx or thrown error from n8n increments the outbox `attempts` and
re-schedules with backoff. After three attempts the event is `dead`; the admin
automation console shows dead letters, stuck reminders (issued but never written
back), and incidents reported by the n8n error workflow. A dead letter can be
requeued from that console, which resets `attempts` and schedules delivery again.
Nothing fails silently.

Convex also runs two cron jobs of its own (`convex/crons.ts`), because n8n owns
the sweep clock and a stopped container would otherwise end reminders without a
trace: one prunes replay rows after 30 days and receipts/incidents after 90, and
one opens an incident when no overdue sweep has landed in 26 hours.

---

## Authorization model

Roles: `user` and `admin`. Resources: tool and loan. The matrix lives in
`convex/lib/policy.ts`; the exhaustiveness test fails if an action is added
without a decision.

| Action | Who |
| --- | --- |
| Create a listing | Any signed-in neighbour |
| Edit/remove a listing | Its owner, or an admin |
| Request a tool | Any signed-in neighbour except the owner |
| Approve/decline | The tool owner only |
| Mark picked up / returned | Either participant |
| Cancel | The borrower, while pending or approved |
| Remove any listing, view all loans, set trusted, read automation | Admin only |
| Requeue a dead letter | Admin only |

Business rules enforced alongside permissions: no request on a removed tool, no
overlapping approved/active dates, no start date in the past, ranges capped at
365 days, at most five open requests per borrower, and only the documented
status transitions are legal.

"Trusted lender" is a **display flag only** — it grants no permission.

---

## Data minimisation

- The public board projects tools to `{id, name, category, condition,
  description, availableNow, busyUntil}` — never owner ids, names, or emails. A
  test asserts the exact key set and that no email or Clerk identifier appears.
- Loan notes stay in Convex. They are not part of any outbound webhook; n8n only
  ever sees the recipient address and the facts needed for the message.
- Availability is derived from open loans on read, not stored, so there is no
  stale personal-data cache to purge.
- Outbound payloads carry `recipientEmail` because the mail adapter needs it;
  switching n8n to another channel means changing the workflow, not the schema.
- Webhook replay rows store only `eventId`, `kind`, and a timestamp.

---

## Verify it

```bash
pnpm typecheck          # strict TS across app, Convex, scripts
pnpm test               # unit + convex-test integration suite
pnpm exec vitest run --coverage   # 100% statements/functions/lines on convex/lib
pnpm verify:workflows   # n8n JSON structure, secret hygiene, HMAC shape
pnpm verify:hmac        # vector + shipped Code nodes parity
pnpm build              # production build
```

`pnpm verify` runs the typecheck, the tests and both verification scripts; CI
runs the same commands plus the coverage gate and a production build on every
push and PR.

The integration suite covers the hostile cases the brief calls out: forged
`ownerId`, stranger editing/deciding, replays, tampered bodies, stale
timestamps, wrong secrets, unsigned calls, duplicate write-backs, double
decisions, overlapping dates, dead-letter escalation, and admin-only reads.

### Convex code generation

`convex/_generated/` is committed so the repo typechecks and CI passes without a
deployment. After changing a schema or function signature, regenerate with
`pnpm exec convex dev --once` and commit the result.

---

## Repository layout

```
app/                    Next.js routes and client components
convex/                 Schema, functions, HTTP routes, pure modules in lib/
convex/lib/policy.ts    Single authorization decision point
convex/lib/hmac.ts      Canonical string, sign, verify, constant-time compare
convex/crons.ts         Retention prune and the overdue-sweep watchdog
n8n/                    Three exported workflows (notify, overdue, error)
scripts/                Workflow and HMAC verification scripts
test-vectors/hmac.json  Pinned HMAC vector used by both runtimes
docs/adr/               Decisions that outlive this feature
docs/04-production.md   Production note: limits, scaling, and what to change first
```

---

## Out of scope (deliberately)

Payments and deposits, in-app messaging, photo uploads, ratings, multi-
neighbourhood tenancy, and browser E2E tests. The README documents them so the
boundary is a decision rather than an omission.

## Production note

See [`docs/04-production.md`](docs/04-production.md) for the honest list of
scaling limits, the availability query, secret rotation, and what to change
before real neighbours use this.
