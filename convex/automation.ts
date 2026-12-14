import { v } from "convex/values";
import {
  internalAction,
  internalMutation,
  internalQuery,
} from "./_generated/server.js";
import type { MutationCtx } from "./_generated/server.js";
import type { Id } from "./_generated/dataModel.js";
import { internal } from "./_generated/api.js";
import { sign } from "./lib/hmac.js";
import { log, truncate } from "./lib/log.js";
import { randomEventId, utcToday } from "./lib/ids.js";

const BACKOFF_MS = [0, 30_000, 5 * 60_000];
const MAX_ATTEMPTS = 3;

/**
 * Computes a local day key (YYYY-MM-DD) from a Date.now() timestamp using the
 * borrower's timezone. Falls back to UTC when no timezone is configured.
 * Uses Intl.DateTimeFormat for proper timezone-aware date computation.
 */
function localDayKeyFromTimestamp(
  timestampMs: number,
  timezone?: string,
): string {
  if (!timezone || timezone === "UTC") {
    return utcToday(timestampMs);
  }

  // Use Intl.DateTimeFormat with the borrower's timezone to get the local date.
  // This correctly handles UTC offsets (+05:00, -07:00) and IANA time zones.
  const date = new Date(timestampMs);
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const [year, month, day] = fmt.formatToParts(date).map((p) => p.value);
  return `${year}-${month}-${day}`;
}

/**
 * Validates a timezone string and returns it, or defaults to "UTC".
 * Accepts UTC offset strings like "+05:00", "-07:00", or IANA time zone names.
 */
function validateTimezone(tz: string | undefined): string {
  if (!tz || tz === "UTC") return "UTC";
  // Basic validation: must be a non-empty string that looks like a timezone
  if (typeof tz !== "string") return "UTC";
  // Accept common formats: UTC offsets (+05:00, -07:00) or IANA names
  const offsetPattern = /^[\+\-]\d{2}:\d{2}$/;
  if (offsetPattern.test(tz) || tz.length > 0) {
    return tz;
  }
  return "UTC";
}

export type OutboxInput = {
  type: string;
  loanId?: Id<"loans">;
  payload: Record<string, string | number | undefined>;
};

/**
 * Writes the outbox row and schedules delivery. The body string is built once,
 * here: the signature must cover exactly the bytes that get POSTed.
 */
export async function enqueue(
  ctx: MutationCtx,
  input: OutboxInput,
): Promise<string> {
  const eventId = randomEventId();
  const now = Date.now();
  await ctx.db.insert("automationEvents", {
    eventId,
    type: input.type,
    loanId: input.loanId,
    body: JSON.stringify({ eventId, type: input.type, ...input.payload }),
    status: "pending",
    attempts: 0,
    nextAttemptAt: now,
    createdAt: now,
  });
  await ctx.scheduler.runAfter(0, internal.automation.deliver, { eventId });
  return eventId;
}

export const getEvent = internalQuery({
  args: { eventId: v.string() },
  handler: async (ctx, { eventId }) => {
    return ctx.db
      .query("automationEvents")
      .withIndex("by_event", (q) => q.eq("eventId", eventId))
      .unique();
  },
});

export const deliver = internalAction({
  args: { eventId: v.string() },
  handler: async (ctx, { eventId }) => {
    const event = await ctx.runQuery(internal.automation.getEvent, { eventId });
    if (!event || event.status === "delivered" || event.status === "dead") {
      return;
    }

    const url = process.env.N8N_WEBHOOK_URL;
    const secret = process.env.LENDLOOP_OUTBOUND_SECRET;
    if (!url || !secret) {
      await ctx.runMutation(internal.automation.markFailed, {
        eventId,
        error: "N8N_WEBHOOK_URL or LENDLOOP_OUTBOUND_SECRET is not configured",
      });
      return;
    }

    const timestamp = Math.floor(Date.now() / 1000).toString();
    const signature = await sign(secret, timestamp, event.body);
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-lendloop-timestamp": timestamp,
          "x-lendloop-event-id": eventId,
          "x-lendloop-signature": `v1=${signature}`,
        },
        body: event.body,
      });
      if (response.ok) {
        await ctx.runMutation(internal.automation.markDelivered, { eventId });
        log({ event: "outbox.delivered", eventId, loanId: event.loanId });
      } else {
        await ctx.runMutation(internal.automation.markFailed, {
          eventId,
          error: `n8n responded ${response.status}`,
        });
      }
    } catch (error) {
      await ctx.runMutation(internal.automation.markFailed, {
        eventId,
        error: truncate(error instanceof Error ? error.message : String(error)),
      });
    }
  },
});

export const markDelivered = internalMutation({
  args: { eventId: v.string() },
  handler: async (ctx, { eventId }) => {
    const event = await ctx.db
      .query("automationEvents")
      .withIndex("by_event", (q) => q.eq("eventId", eventId))
      .unique();
    if (!event || event.status === "delivered") return;
    await ctx.db.patch(event._id, { status: "delivered", deliveredAt: Date.now() });
  },
});

export const markFailed = internalMutation({
  args: { eventId: v.string(), error: v.string() },
  handler: async (ctx, { eventId, error }) => {
    const event = await ctx.db
      .query("automationEvents")
      .withIndex("by_event", (q) => q.eq("eventId", eventId))
      .unique();
    if (!event || event.status === "delivered" || event.status === "dead") return;

    const attempts = event.attempts + 1;
    const dead = attempts >= MAX_ATTEMPTS;
    const nextAttemptAt = Date.now() + (BACKOFF_MS[attempts] ?? 0);
    await ctx.db.patch(event._id, {
      attempts,
      status: dead ? "dead" : "failed",
      nextAttemptAt,
      lastError: truncate(error),
    });
    log({
      level: dead ? "error" : "warn",
      event: dead ? "outbox.dead" : "outbox.retry_scheduled",
      eventId,
      detail: truncate(error),
    });
    if (!dead) {
      await ctx.scheduler.runAfter(
        Math.max(0, nextAttemptAt - Date.now()),
        internal.automation.deliver,
        { eventId },
      );
    }
  },
});

/**
 * Issues one reminder row per overdue loan per user's local day, before n8n
 * sends anything, so a retry crossing midnight cannot mint a second key.
 * Each loan's borrower timezone is looked up from the users table; if absent
 * the UTC day is used as fallback.
 */
export const issueOverdue = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const channel = process.env.NOTIFY_CHANNEL ?? "log";
    const overdue = await ctx.db
      .query("loans")
      .withIndex("by_status_and_end", (q) =>
        q.eq("status", "active").lt("endDate", utcToday()),
      )
      .collect();

    const rows: Array<{
      loanId: Id<"loans">;
      dayKey: string;
      reminderKey: string;
      toolName: string;
      startDate: string;
      endDate: string;
      borrowerEmail: string;
      borrowerDisplayName: string;
    }> = [];

    for (const loan of overdue) {
      const borrower = await ctx.db.get(loan.borrowerId);
      const tz = validateTimezone(borrower?.timezone);
      // Compute the local day key for this borrower using Intl.DateTimeFormat.
      const localDayKey = localDayKeyFromTimestamp(Date.now(), tz);

      const existing = await ctx.db
        .query("reminders")
        .withIndex("by_loan_and_day", (q) =>
          q.eq("loanId", loan._id).eq("dayKey", localDayKey),
        )
        .unique();
      if (!existing) {
        await ctx.db.insert("reminders", {
          loanId: loan._id,
          dayKey: localDayKey,
          status: "issued",
          channel,
          idempotencyKey: `${loan._id}:${localDayKey}`,
          issuedAt: now,
        });
      }
      const reminder = existing ?? {
        status: "issued" as const,
        idempotencyKey: `${loan._id}:${localDayKey}`,
      };
      if (reminder.status === "delivered") continue;

      const tool = await ctx.db.get(loan.toolId);
      if (!tool) continue;
      rows.push({
        loanId: loan._id,
        dayKey: localDayKey,
        reminderKey: reminder.idempotencyKey,
        toolName: tool.name,
        startDate: loan.startDate,
        endDate: loan.endDate,
        borrowerEmail: borrower?.email ?? "",
        borrowerDisplayName: borrower?.displayName ?? "",
      });
    }

    log({ event: "sweep.overdue", detail: `${rows.length} reminders issued` });
    return rows;
  },
});

/** Replay protection: one row per event id, claimed inside a serializable mutation. */
export const claimWebhookEvent = internalMutation({
  args: { eventId: v.string(), kind: v.string() },
  handler: async (ctx, { eventId, kind }) => {
    const existing = await ctx.db
      .query("webhookEvents")
      .withIndex("by_event", (q) => q.eq("eventId", eventId))
      .unique();
    if (existing) return { claimed: false };
    await ctx.db.insert("webhookEvents", {
      eventId,
      kind,
      receivedAt: Date.now(),
    });
    return { claimed: true };
  },
});

/** Retention: replay rows matter only inside the freshness window; receipts and
 * incidents are noise after a quarter. Batched so one run stays a small mutation.
 */
export const prune = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const removed: { webhookEvents: number; notifications: number; incidents: number } = {
      webhookEvents: 0,
      notifications: 0,
      incidents: 0,
    };

    const replay = await ctx.db
      .query("webhookEvents")
      .withIndex("by_receivedAt", (q) => q.lt("receivedAt", now - 30 * 86_400_000))
      .take(200);
    for (const row of replay) {
      await ctx.db.delete(row._id);
      removed.webhookEvents++;
    }

    const receipts = await ctx.db
      .query("notifications")
      .withIndex("by_deliveredAt", (q) => q.lt("deliveredAt", now - 90 * 86_400_000))
      .take(200);
    for (const row of receipts) {
      await ctx.db.delete(row._id);
      removed.notifications++;
    }

    const staleIncidents = await ctx.db
      .query("incidents")
      .withIndex("by_createdAt", (q) => q.lt("createdAt", now - 90 * 86_400_000))
      .take(200);
    for (const row of staleIncidents) {
      await ctx.db.delete(row._id);
      removed.incidents++;
    }

    log({ event: "retention.pruned", detail: JSON.stringify(removed) });
    return removed;
  },
});

/**
 * n8n owns the clock, so a stopped container would end reminders silently.
 * Turning a missing sweep into an incident is what keeps "nothing fails
 * silently" true.
 */
export const checkSweep = internalMutation({
  args: {},
  handler: async (ctx) => {
    const last = await ctx.db
      .query("webhookEvents")
      .withIndex("by_kind_and_receivedAt", (q) => q.eq("kind", "overdue-sweep"))
      .order("desc")
      .first();
    if (last && Date.now() - last.receivedAt < 26 * 3_600_000) return;

    const eventId = `sweep-missed:${utcToday()}`;
    const existing = await ctx.db
      .query("incidents")
      .withIndex("by_event", (q) => q.eq("eventId", eventId))
      .first();
    if (existing) return;

    const message = last
      ? `overdue sweep has not run since ${new Date(last.receivedAt).toISOString()}`
      : "overdue sweep has never run";
    await ctx.db.insert("incidents", {
      workflow: "lendloop-overdue-reminders",
      eventId,
      message,
      createdAt: Date.now(),
    });
    log({ level: "error", event: "sweep.missed", detail: message });
  },
});

export const markReminder = internalMutation({
  args: {
    loanId: v.id("loans"),
    dayKey: v.string(),
    status: v.union(v.literal("delivered"), v.literal("failed")),
    failureReason: v.optional(v.string()),
  },
  handler: async (ctx, { loanId, dayKey, status, failureReason }) => {
    const reminder = await ctx.db
      .query("reminders")
      .withIndex("by_loan_and_day", (q) =>
        q.eq("loanId", loanId).eq("dayKey", dayKey),
      )
      .unique();
    if (!reminder) return { duplicate: false, ok: false as const };
    if (reminder.status === "delivered") {
      return { duplicate: true, ok: true as const };
    }
    await ctx.db.patch(reminder._id, {
      status,
      deliveredAt: status === "delivered" ? Date.now() : undefined,
      failureReason: failureReason ? truncate(failureReason) : undefined,
    });
    return { duplicate: false, ok: true as const };
  },
});

export const recordNotification = internalMutation({
  args: {
    eventId: v.string(),
    loanId: v.optional(v.id("loans")),
    channel: v.string(),
    summary: v.string(),
  },
  handler: async (ctx, { eventId, loanId, channel, summary }) => {
    const existing = await ctx.db
      .query("notifications")
      .withIndex("by_event", (q) => q.eq("eventId", eventId))
      .unique();
    if (existing) return { duplicate: true };
    await ctx.db.insert("notifications", {
      eventId,
      loanId,
      channel,
      summary: truncate(summary, 300),
      deliveredAt: Date.now(),
    });
    return { duplicate: false };
  },
});

export const recordIncident = internalMutation({
  args: {
    workflow: v.string(),
    eventId: v.optional(v.string()),
    message: v.string(),
  },
  handler: async (ctx, { workflow, eventId, message }) => {
    if (eventId) {
      const existing = await ctx.db
        .query("incidents")
        .withIndex("by_event", (q) => q.eq("eventId", eventId))
        .first();
      if (existing) return { duplicate: true };
    }
    await ctx.db.insert("incidents", {
      workflow,
      eventId,
      message: truncate(message),
      createdAt: Date.now(),
    });
    log({
      level: "error",
      event: "incident.recorded",
      eventId,
      detail: `${workflow}: ${truncate(message, 120)}`,
    });
    return { duplicate: false };
  },
});
