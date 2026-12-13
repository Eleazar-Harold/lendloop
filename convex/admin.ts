import { v } from "convex/values";
import { paginationOptsValidator } from "convex/server";
import { mutation, query } from "./_generated/server.js";
import { internal } from "./_generated/api.js";
import { requireAdmin } from "./lib/auth.js";
import { assertAllowed, fail } from "./lib/errors.js";
import { decide } from "./lib/policy.js";

export const listAllLoans = query({
  args: {
    status: v.optional(
      v.union(
        v.literal("pending"),
        v.literal("approved"),
        v.literal("declined"),
        v.literal("active"),
        v.literal("returned"),
        v.literal("cancelled"),
      ),
    ),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, { status, paginationOpts }) => {
    const actor = await requireAdmin(ctx);
    assertAllowed(decide(actor, "admin.viewAllLoans", { kind: "none" }));
    const page = status
      ? await ctx.db
          .query("loans")
          .withIndex("by_status_and_end", (q) => q.eq("status", status))
          .paginate(paginationOpts)
      : await ctx.db.query("loans").paginate(paginationOpts);

    const rows = await Promise.all(
      page.page.map(async (loan) => {
        const [tool, owner, borrower] = await Promise.all([
          ctx.db.get(loan.toolId),
          ctx.db.get(loan.ownerId),
          ctx.db.get(loan.borrowerId),
        ]);
        return {
          loanId: loan._id,
          toolId: loan.toolId,
          toolName: tool?.name ?? "(removed tool)",
          ownerName: owner?.displayName ?? "Neighbour",
          borrowerName: borrower?.displayName ?? "Neighbour",
          startDate: loan.startDate,
          endDate: loan.endDate,
          status: loan.status,
          requestedAt: loan.requestedAt,
        };
      }),
    );
    return { ...page, page: rows };
  },
});

export const removeListing = mutation({
  args: { toolId: v.id("tools"), reason: v.string() },
  handler: async (ctx, { toolId, reason }) => {
    const actor = await requireAdmin(ctx);
    const tool = await ctx.db.get(toolId);
    if (!tool) fail("NOT_FOUND", "tool");
    assertAllowed(
      decide(actor, "admin.removeListing", {
        kind: "tool",
        ownerId: tool.ownerId,
        status: tool.status,
      }),
    );
    await ctx.db.patch(toolId, {
      status: "removed",
      removedBy: actor.userId,
      removedAt: Date.now(),
    });
    await ctx.db.insert("auditLog", {
      actorId: actor.userId,
      action: "admin.removeListing",
      targetType: "tools",
      targetId: toolId,
      detail: reason.trim().slice(0, 300),
      at: Date.now(),
    });
    return { reason: reason.trim().slice(0, 300) };
  },
});

/** Dead letters are visible in the console; this is the human's only recovery path. */
export const requeueEvent = mutation({
  args: { eventId: v.string() },
  handler: async (ctx, { eventId }) => {
    const actor = await requireAdmin(ctx);
    assertAllowed(decide(actor, "admin.requeueEvent", { kind: "none" }));
    const event = await ctx.db
      .query("automationEvents")
      .withIndex("by_event", (q) => q.eq("eventId", eventId))
      .unique();
    if (!event) fail("NOT_FOUND", "event");
    if (event.status !== "dead") fail("CONFLICT", "only_dead_letters");

    await ctx.db.patch(event._id, {
      status: "pending",
      attempts: 0,
      nextAttemptAt: Date.now(),
      lastError: undefined,
    });
    await ctx.scheduler.runAfter(0, internal.automation.deliver, { eventId });
    await ctx.db.insert("auditLog", {
      actorId: actor.userId,
      action: "admin.requeueEvent",
      targetType: "automationEvents",
      targetId: eventId,
      at: Date.now(),
    });
    return { requeued: true };
  },
});

export const setTrusted = mutation({
  args: { userId: v.id("users"), trusted: v.boolean() },
  handler: async (ctx, { userId, trusted }) => {
    const actor = await requireAdmin(ctx);
    assertAllowed(decide(actor, "admin.setTrusted", { kind: "none" }));
    const user = await ctx.db.get(userId);
    if (!user) fail("NOT_FOUND", "user");
    await ctx.db.patch(userId, { trustedLender: trusted });
    await ctx.db.insert("auditLog", {
      actorId: actor.userId,
      action: "admin.setTrusted",
      targetType: "users",
      targetId: userId,
      at: Date.now(),
    });
  },
});

export const listUsers = query({
  args: { paginationOpts: paginationOptsValidator },
  handler: async (ctx, { paginationOpts }) => {
    const actor = await requireAdmin(ctx);
    assertAllowed(decide(actor, "admin.viewAllLoans", { kind: "none" }));
    const page = await ctx.db.query("users").paginate(paginationOpts);
    return {
      ...page,
      page: page.page.map((user) => ({
        userId: user._id,
        displayName: user.displayName,
        email: user.email,
        role: user.role,
        trustedLender: user.trustedLender,
      })),
    };
  },
});

/** Everything the Automation page needs, in one authorized read. */
export const listAutomation = query({
  args: {},
  handler: async (ctx) => {
    const actor = await requireAdmin(ctx);
    assertAllowed(decide(actor, "admin.readAutomation", { kind: "none" }));

    const [events, incidents, reminders, auditRows] = await Promise.all([
      ctx.db.query("automationEvents").withIndex("by_createdAt").order("desc").take(50),
      ctx.db.query("incidents").order("desc").take(50),
      // Stuck = issued and never written back, so ask for that status directly;
      // taking the latest 50 rows first would hide old ones behind delivered rows.
      ctx.db
        .query("reminders")
        .withIndex("by_status_and_issued", (q) => q.eq("status", "issued"))
        .order("desc")
        .take(50),
      ctx.db.query("auditLog").withIndex("by_at").order("desc").take(50),
    ]);

    const loanIds = Array.from(
      new Set(reminders.map((reminder) => reminder.loanId)),
    );
    const loanLabels = new Map<string, string>();
    for (const loanId of loanIds) {
      const loan = await ctx.db.get(loanId);
      const tool = loan ? await ctx.db.get(loan.toolId) : null;
      loanLabels.set(loanId, tool?.name ?? "(removed tool)");
    }

    return {
      events: events.map((event) => ({
        eventId: event.eventId,
        type: event.type,
        loanId: event.loanId ?? null,
        status: event.status,
        attempts: event.attempts,
        lastError: event.lastError ?? null,
        createdAt: event.createdAt,
        deliveredAt: event.deliveredAt ?? null,
      })),
      incidents: incidents.map((incident) => ({
        workflow: incident.workflow,
        eventId: incident.eventId ?? null,
        message: incident.message,
        createdAt: incident.createdAt,
      })),
      stuckReminders: reminders
        .filter((reminder) => reminder.status === "issued")
        .map((reminder) => ({
          loanId: reminder.loanId,
          toolName: loanLabels.get(reminder.loanId) ?? "(removed tool)",
          dayKey: reminder.dayKey,
          issuedAt: reminder.issuedAt,
        })),
      audit: auditRows.map((row) => ({
        action: row.action,
        targetType: row.targetType,
        targetId: row.targetId,
        detail: row.detail ?? null,
        at: row.at,
      })),
    };
  },
});
