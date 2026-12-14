import { httpRouter } from "convex/server";
import { httpAction } from "./_generated/server.js";
import type { Id } from "./_generated/dataModel.js";
import { internal } from "./_generated/api.js";
import { verifyRequest } from "./lib/hmac.js";
import type { VerifyError } from "./lib/hmac.js";
import { log } from "./lib/log.js";

const STATUS_BY_ERROR: Record<VerifyError, number> = {
  missing_header: 401,
  malformed_signature: 401,
  bad_sig: 401,
  stale: 401,
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function parseJson<T>(rawBody: string): T | null {
  try {
    return JSON.parse(rawBody) as T;
  } catch {
    return null;
  }
}

const http = httpRouter();

// Health check
http.route({
  path: "/health",
  method: "GET",
  handler: httpAction(async () => {
    return json({
      ok: true,
      service: "lendloop",
      build: process.env.BUILD_SHA ?? "dev",
    });
  }),
});

/**
 * Daily sweep. Raw body, signature and event id are verified before anything is
 * issued; the event id is claimed against the replay table. Rows themselves are
 * idempotent per (loanId, dayKey), so a replayed sweep cannot double-send.
 */
http.route({
  path: "/automation/overdue",
  method: "GET",
  handler: httpAction(async (ctx, req) => {
    const verified = await verifyRequest(req, [process.env.LENDLOOP_INBOUND_SECRET!]);
    if (!verified.ok) {
      log({ level: "warn", event: "http.rejected", detail: verified.error });
      return json({ error: verified.error }, STATUS_BY_ERROR[verified.error]);
    }
    // Safety net: if no inbound secret was configured, reject with 500.
    if (!process.env.LENDLOOP_INBOUND_SECRET) {
      log({ level: "error", event: "http.no_inbound_secret", detail: "LENDLOOP_INBOUND_SECRET not configured" });
      return json({ error: "no_secret" }, 500);
    }

    const claim = await ctx.runMutation(internal.automation.claimWebhookEvent, {
      eventId: verified.eventId,
      kind: "overdue-sweep",
    });
    if (!claim.claimed) return json({ error: "replayed" }, 409);

    const rows = await ctx.runMutation(internal.automation.issueOverdue, {});
    log({ event: "http.overdue", detail: `${rows.length} rows issued` });
    return json({ rows });
  }),
});

/**
 * Reminder write-back. Idempotency authority is the one (loanId, dayKey)
 * reminder row, read before insert inside the serializable mutation, so any
 * number of retries converge on one delivered row and answer 200
 * {duplicate:true} rather than a retry-triggering error.
 */
http.route({
  path: "/automation/reminders",
  method: "POST",
  handler: httpAction(async (ctx, req) => {
    const verified = await verifyRequest(req, [process.env.LENDLOOP_INBOUND_SECRET!]);
    if (!verified.ok) {
      log({ level: "warn", event: "http.rejected", detail: verified.error });
      return json({ error: verified.error }, STATUS_BY_ERROR[verified.error]);
    }
    // Safety net: if no inbound secret was configured, reject with 500.
    if (!process.env.LENDLOOP_INBOUND_SECRET) {
      log({ level: "error", event: "http.no_inbound_secret", detail: "LENDLOOP_INBOUND_SECRET not configured" });
      return json({ error: "no_secret" }, 500);
    }

    const body = parseJson<{
      loanId?: string;
      dayKey?: string;
      status?: "delivered" | "failed";
      failureReason?: string;
    }>(verified.rawBody);
    if (!body?.loanId || !body.dayKey || !body.status) {
      return json({ error: "invalid_payload" }, 422);
    }

    const result = await ctx.runMutation(internal.automation.markReminder, {
      loanId: body.loanId as Id<"loans">,
      dayKey: body.dayKey,
      status: body.status,
      failureReason: body.failureReason,
    });
    if (!result.ok) return json({ error: "unknown_reminder" }, 404);

    await ctx.runMutation(internal.automation.claimWebhookEvent, {
      eventId: verified.eventId,
      kind: "reminder-writeback",
    });
    return json({ ok: true, duplicate: result.duplicate });
  }),
});

/** Notification receipt, keyed by the originating event id. Safe to retry. */
http.route({
  path: "/automation/notifications",
  method: "POST",
  handler: httpAction(async (ctx, req) => {
    const verified = await verifyRequest(req, [process.env.LENDLOOP_INBOUND_SECRET!]);
    if (!verified.ok) {
      log({ level: "warn", event: "http.rejected", detail: verified.error });
      return json({ error: verified.error }, STATUS_BY_ERROR[verified.error]);
    }
    // Safety net: if no inbound secret was configured, reject with 500.
    if (!process.env.LENDLOOP_INBOUND_SECRET) {
      log({ level: "error", event: "http.no_inbound_secret", detail: "LENDLOOP_INBOUND_SECRET not configured" });
      return json({ error: "no_secret" }, 500);
    }

    const body = parseJson<{
      eventId?: string;
      loanId?: string;
      channel?: string;
      summary?: string;
    }>(verified.rawBody);
    if (!body?.loanId || !body.channel || !body.summary) {
      return json({ error: "invalid_payload" }, 422);
    }

    const result = await ctx.runMutation(internal.automation.recordNotification, {
      eventId: body.eventId ?? verified.eventId,
      loanId: body.loanId as Id<"loans">,
      channel: body.channel,
      summary: body.summary,
    });
    return json({ ok: true, duplicate: result.duplicate });
  }),
});

/** Error-workflow sink. Coalesced per (workflow, eventId). */
http.route({
  path: "/automation/incidents",
  method: "POST",
  handler: httpAction(async (ctx, req) => {
    const verified = await verifyRequest(req, [process.env.LENDLOOP_INBOUND_SECRET!]);
    if (!verified.ok) {
      log({ level: "warn", event: "http.rejected", detail: verified.error });
      return json({ error: verified.error }, STATUS_BY_ERROR[verified.error]);
    }
    // Validate before claiming: a malformed signed body must not burn the event id,
    // otherwise the retry with the fixed payload is refused as a replay.
    const body = parseJson<{ workflow?: string; message?: string }>(
      verified.rawBody,
    );
    if (!body?.workflow || !body.message) {
      return json({ error: "invalid_payload" }, 422);
    }

    const claim = await ctx.runMutation(internal.automation.claimWebhookEvent, {
      eventId: verified.eventId,
      kind: "incident",
    });
    if (!claim.claimed) return json({ error: "replayed", duplicate: true }, 409);

    const result = await ctx.runMutation(internal.automation.recordIncident, {
      workflow: body.workflow,
      eventId: verified.eventId,
      message: body.message,
    });
    return json({ ok: true, duplicate: result.duplicate });
  }),
});

export default http;
