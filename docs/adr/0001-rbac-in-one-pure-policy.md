# ADR 0001 — One pure authorization decision point, enforced in Convex

- Status: accepted
- Date: 2026-12-12

## Context

The brief requires RBAC enforced inside Convex functions, not only in the UI.
Scattering role checks across twelve mutations produces drift: one forgotten
branch is a vulnerability, and reviewers cannot see the whole policy at once.

## Decision

All authorization flows through `decide(actor, action, resource)` in
`convex/lib/policy.ts`. It is pure — no database, no context, no I/O — and
returns `{allowed:true}` or `{allowed:false, code}`. Convex functions follow a
fixed shape: load the resource, ask `decide`, assert, mutate, audit. Status-only
denials (`loan_not_decidable`, etc.) are mapped to `INVALID_TRANSITION` so a
client can distinguish "not allowed" from "wrong state".

An exhaustiveness test enumerates every action against every resource kind and
actor role, and asserts the action union length, so adding an action without a
decision fails CI.

## Consequences

- The whole policy is readable in one screen and testable without a database.
- Deny codes are stable identifiers the UI can translate.
- Admins are not automatically super-users over loans: only the tool owner may
  decide a request. Moderation happens through `admin.removeListing`, which is
  audited.
- Adding an action means touching the union, the switch, and the test — three
  deliberate steps.
