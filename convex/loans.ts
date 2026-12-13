import { v } from "convex/values";
import { mutation, query } from "./_generated/server.js";
import type { QueryCtx } from "./_generated/server.js";
import type { Doc, Id } from "./_generated/dataModel.js";
import { requireActor } from "./lib/auth.js";
import { fail, assertAllowed } from "./lib/errors.js";
import { decide as authorize } from "./lib/policy.js";
import type { Decision } from "./lib/policy.js";
import { hasOverlap } from "./lib/availability.js";
import { enqueue } from "./automation.js";
import { utcToday } from "./lib/ids.js";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_SPAN_DAYS = 365;
const MAX_PENDING_REQUESTS = 5;

function assertRange(startDate: string, endDate: string): void {
  if (!DATE_RE.test(startDate) || !DATE_RE.test(endDate)) {
    fail("INVALID_ARGUMENT", "dates must be YYYY-MM-DD");
  }
  const start = Date.parse(`${startDate}T00:00:00Z`);
  const end = Date.parse(`${endDate}T00:00:00Z`);
  if (Number.isNaN(start) || Number.isNaN(end)) {
    fail("INVALID_ARGUMENT", "invalid date");
  }
  if (start > end) fail("INVALID_ARGUMENT", "startDate must be on or before endDate");
  if (start < Date.parse(`${utcToday()}T00:00:00Z`)) {
    fail("INVALID_ARGUMENT", "startDate cannot be in the past");
  }
  if (end - start > MAX_SPAN_DAYS * 86_400_000) {
    fail("INVALID_ARGUMENT", `range cannot exceed ${MAX_SPAN_DAYS} days`);
  }
}

/** Status-only denials are transition errors, not permission errors. */
function assertTransitionDecision(decision: Decision): void {
  if (decision.allowed) return;
  const transitionCodes = [
    "loan_not_decidable",
    "loan_not_pickable",
    "loan_not_returnable",
    "loan_not_cancellable",
  ] as const;
  if ((transitionCodes as readonly string[]).includes(decision.code)) {
    fail("INVALID_TRANSITION", decision.code);
  }
  fail("FORBIDDEN", decision.code);
}

function eventPayload(
  loan: Doc<"loans">,
  tool: Doc<"tools">,
  recipient: Doc<"users">,
  actorName: string,
) {
  return {
    loanId: loan._id,
    toolName: tool.name,
    category: tool.category,
    startDate: loan.startDate,
    endDate: loan.endDate,
    recipientEmail: recipient.email,
    recipientDisplayName: recipient.displayName,
    actorDisplayName: actorName,
  };
}

export const request = mutation({
  args: {
    toolId: v.id("tools"),
    startDate: v.string(),
    endDate: v.string(),
    note: v.optional(v.string()),
  },
  handler: async (ctx, { toolId, startDate, endDate, note }) => {
    const actor = await requireActor(ctx);
    const tool = await ctx.db.get(toolId);
    if (!tool) fail("NOT_FOUND", "tool");
    assertAllowed(
      authorize(actor, "loan.request", {
        kind: "tool",
        ownerId: tool.ownerId,
        status: tool.status,
      }),
    );
    assertRange(startDate, endDate);
    // Keeps one account from stacking requests until an owner's inbox is the abuse surface.
    const open = await ctx.db
      .query("loans")
      .withIndex("by_borrower_and_status", (q) =>
        q.eq("borrowerId", actor.userId).eq("status", "pending"),
      )
      .take(MAX_PENDING_REQUESTS);
    if (open.length >= MAX_PENDING_REQUESTS) {
      fail("LIMIT_REACHED", "too_many_pending_requests");
    }
    if (await hasOverlap(ctx, toolId, startDate, endDate)) {
      fail("CONFLICT", "dates_unavailable");
    }

    const now = Date.now();
    const loanId = await ctx.db.insert("loans", {
      toolId,
      ownerId: tool.ownerId,
      borrowerId: actor.userId,
      startDate,
      endDate,
      status: "pending",
      requestedAt: now,
      note: note?.trim() ? note.trim().slice(0, 500) : undefined,
      createdAt: now,
    });

    const [owner, borrower] = await Promise.all([
      ctx.db.get(tool.ownerId),
      ctx.db.get(actor.userId),
    ]);
    if (owner && borrower) {
      const loan = await ctx.db.get(loanId);
      if (loan) {
        await enqueue(ctx, {
          type: "loan.requested",
          loanId,
          payload: eventPayload(loan, tool, owner, borrower.displayName),
        });
      }
    }
    return { loanId };
  },
});

export const decide = mutation({
  args: {
    loanId: v.id("loans"),
    decision: v.union(v.literal("approve"), v.literal("decline")),
    reason: v.optional(v.string()),
  },
  handler: async (ctx, { loanId, decision, reason }) => {
    const actor = await requireActor(ctx);
    const loan = await ctx.db.get(loanId);
    if (!loan) fail("NOT_FOUND", "loan");
    assertTransitionDecision(
      authorize(actor, "loan.decide", {
        kind: "loan",
        ownerId: loan.ownerId,
        borrowerId: loan.borrowerId,
        status: loan.status,
      }),
    );

    const nextStatus = decision === "approve" ? "approved" : "declined";
    if (
      decision === "approve" &&
      (await hasOverlap(ctx, loan.toolId, loan.startDate, loan.endDate, loanId))
    ) {
      fail("CONFLICT", "dates_unavailable");
    }

    await ctx.db.patch(loanId, {
      status: nextStatus,
      decidedAt: Date.now(),
      declineReason:
        decision === "decline" && reason?.trim()
          ? reason.trim().slice(0, 300)
          : undefined,
    });

    const [tool, borrower, owner] = await Promise.all([
      ctx.db.get(loan.toolId),
      ctx.db.get(loan.borrowerId),
      ctx.db.get(loan.ownerId),
    ]);
    if (tool && borrower && owner) {
      await enqueue(ctx, {
        type: decision === "approve" ? "loan.approved" : "loan.declined",
        loanId,
        payload: eventPayload(loan, tool, borrower, owner.displayName),
      });
    }
    return { status: nextStatus };
  },
});

export const markPickedUp = mutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, { loanId }) => {
    const actor = await requireActor(ctx);
    const loan = await ctx.db.get(loanId);
    if (!loan) fail("NOT_FOUND", "loan");
    assertTransitionDecision(
      authorize(actor, "loan.markPickedUp", {
        kind: "loan",
        ownerId: loan.ownerId,
        borrowerId: loan.borrowerId,
        status: loan.status,
      }),
    );
    await ctx.db.patch(loanId, { status: "active" });
  },
});

export const markReturned = mutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, { loanId }) => {
    const actor = await requireActor(ctx);
    const loan = await ctx.db.get(loanId);
    if (!loan) fail("NOT_FOUND", "loan");
    assertTransitionDecision(
      authorize(actor, "loan.markReturned", {
        kind: "loan",
        ownerId: loan.ownerId,
        borrowerId: loan.borrowerId,
        status: loan.status,
      }),
    );
    await ctx.db.patch(loanId, { status: "returned", returnedAt: Date.now() });

    const [tool, owner, borrower] = await Promise.all([
      ctx.db.get(loan.toolId),
      ctx.db.get(loan.ownerId),
      ctx.db.get(loan.borrowerId),
    ]);
    if (tool && owner && borrower) {
      await enqueue(ctx, {
        type: "loan.returned",
        loanId,
        payload: eventPayload(loan, tool, owner, borrower.displayName),
      });
    }
  },
});

export const cancel = mutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, { loanId }) => {
    const actor = await requireActor(ctx);
    const loan = await ctx.db.get(loanId);
    if (!loan) fail("NOT_FOUND", "loan");
    assertTransitionDecision(
      authorize(actor, "loan.cancel", {
        kind: "loan",
        ownerId: loan.ownerId,
        borrowerId: loan.borrowerId,
        status: loan.status,
      }),
    );
    await ctx.db.patch(loanId, { status: "cancelled" });

    const [tool, owner, borrower] = await Promise.all([
      ctx.db.get(loan.toolId),
      ctx.db.get(loan.ownerId),
      ctx.db.get(loan.borrowerId),
    ]);
    if (tool && owner && borrower) {
      await enqueue(ctx, {
        type: "loan.cancelled",
        loanId,
        payload: eventPayload(loan, tool, owner, borrower.displayName),
      });
    }
  },
});

async function decorate(ctx: QueryCtx, loan: Doc<"loans">, otherUserId: Id<"users">) {
  const [tool, other] = await Promise.all([
    ctx.db.get(loan.toolId),
    ctx.db.get(otherUserId),
  ]);
  return {
    loanId: loan._id,
    toolName: tool?.name ?? "(removed tool)",
    otherPartyName: other?.displayName ?? "Neighbour",
    startDate: loan.startDate,
    endDate: loan.endDate,
    status: loan.status,
    note: loan.note ?? null,
    declineReason: loan.declineReason ?? null,
    requestedAt: loan.requestedAt,
  };
}

export const listIncoming = query({
  args: {},
  handler: async (ctx) => {
    const actor = await requireActor(ctx);
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_owner", (q) => q.eq("ownerId", actor.userId))
      .collect();
    const rows = await Promise.all(
      loans.map((loan) => decorate(ctx, loan, loan.borrowerId)),
    );
    return rows.sort((a, b) => b.requestedAt - a.requestedAt);
  },
});

export const listMine = query({
  args: {},
  handler: async (ctx) => {
    const actor = await requireActor(ctx);
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_borrower", (q) => q.eq("borrowerId", actor.userId))
      .collect();
    const rows = await Promise.all(
      loans.map((loan) => decorate(ctx, loan, loan.ownerId)),
    );
    return rows.sort((a, b) => b.requestedAt - a.requestedAt);
  },
});

/**
 * Bonus surface: the per-loan automation trail ("reminder sent 2 days ago").
 * Visible to the two participants and to admins.
 */
export const activity = query({
  args: { loanId: v.id("loans") },
  handler: async (ctx, { loanId }) => {
    const actor = await requireActor(ctx);
    const loan = await ctx.db.get(loanId);
    if (!loan) fail("NOT_FOUND", "loan");
    const isParticipant =
      loan.ownerId === actor.userId || loan.borrowerId === actor.userId;
    if (!isParticipant && actor.role !== "admin") {
      fail("FORBIDDEN", "not_participant");
    }

    const [reminders, events] = await Promise.all([
      ctx.db
        .query("reminders")
        .withIndex("by_loan_and_day", (q) => q.eq("loanId", loanId))
        .collect(),
      ctx.db
        .query("automationEvents")
        .withIndex("by_loan", (q) => q.eq("loanId", loanId))
        .collect(),
    ]);

    return {
      reminders: reminders
        .sort((a, b) => b.issuedAt - a.issuedAt)
        .map((reminder) => ({
          dayKey: reminder.dayKey,
          status: reminder.status,
          channel: reminder.channel,
          issuedAt: reminder.issuedAt,
          deliveredAt: reminder.deliveredAt ?? null,
          failureReason: reminder.failureReason ?? null,
        })),
      events: events
        .sort((a, b) => b.createdAt - a.createdAt)
        .map((event) => ({
          eventId: event.eventId,
          type: event.type,
          status: event.status,
          attempts: event.attempts,
          lastError: event.lastError ?? null,
          createdAt: event.createdAt,
          deliveredAt: event.deliveredAt ?? null,
        })),
    };
  },
});
