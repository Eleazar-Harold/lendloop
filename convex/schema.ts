import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export const ROLES = ["user", "admin"] as const;
export const TOOL_CATEGORIES = [
  "power_tools",
  "garden",
  "camping",
  "kitchen",
  "sports",
  "other",
] as const;
export const TOOL_CONDITIONS = ["new", "good", "fair", "worn"] as const;
export const LOAN_STATUSES = [
  "pending",
  "approved",
  "declined",
  "active",
  "returned",
  "cancelled",
] as const;

export default defineSchema({
  users: defineTable({
    tokenIdentifier: v.string(),
    clerkUserId: v.string(),
    displayName: v.string(),
    email: v.string(),
    role: v.union(v.literal("user"), v.literal("admin")),
    trustedLender: v.boolean(),
    createdAt: v.number(),
  })
    .index("by_token", ["tokenIdentifier"])
    .index("by_email", ["email"]),

  tools: defineTable({
    ownerId: v.id("users"),
    name: v.string(),
    category: v.union(
      v.literal("power_tools"),
      v.literal("garden"),
      v.literal("camping"),
      v.literal("kitchen"),
      v.literal("sports"),
      v.literal("other"),
    ),
    condition: v.union(
      v.literal("new"),
      v.literal("good"),
      v.literal("fair"),
      v.literal("worn"),
    ),
    description: v.string(),
    status: v.union(v.literal("active"), v.literal("removed")),
    removedBy: v.optional(v.id("users")),
    removedAt: v.optional(v.number()),
    createdAt: v.number(),
  })
    .index("by_status_and_category", ["status", "category"])
    .index("by_owner", ["ownerId"]),

  loans: defineTable({
    toolId: v.id("tools"),
    ownerId: v.id("users"),
    borrowerId: v.id("users"),
    startDate: v.string(),
    endDate: v.string(),
    status: v.union(
      v.literal("pending"),
      v.literal("approved"),
      v.literal("declined"),
      v.literal("active"),
      v.literal("returned"),
      v.literal("cancelled"),
    ),
    requestedAt: v.number(),
    decidedAt: v.optional(v.number()),
    returnedAt: v.optional(v.number()),
    declineReason: v.optional(v.string()),
    note: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_tool_and_status", ["toolId", "status"])
    .index("by_borrower", ["borrowerId"])
    .index("by_owner", ["ownerId"])
    .index("by_status_and_end", ["status", "endDate"]),

  reminders: defineTable({
    loanId: v.id("loans"),
    dayKey: v.string(),
    status: v.union(
      v.literal("issued"),
      v.literal("delivered"),
      v.literal("failed"),
    ),
    channel: v.string(),
    idempotencyKey: v.string(),
    issuedAt: v.number(),
    deliveredAt: v.optional(v.number()),
    failureReason: v.optional(v.string()),
  })
    .index("by_loan_and_day", ["loanId", "dayKey"])
    .index("by_status_and_issued", ["status", "issuedAt"]),

  notifications: defineTable({
    eventId: v.string(),
    loanId: v.optional(v.id("loans")),
    channel: v.string(),
    summary: v.string(),
    deliveredAt: v.number(),
  }).index("by_event", ["eventId"]),

  automationEvents: defineTable({
    eventId: v.string(),
    type: v.string(),
    loanId: v.optional(v.id("loans")),
    body: v.string(),
    status: v.union(
      v.literal("pending"),
      v.literal("delivered"),
      v.literal("failed"),
      v.literal("dead"),
    ),
    attempts: v.number(),
    nextAttemptAt: v.number(),
    lastError: v.optional(v.string()),
    createdAt: v.number(),
    deliveredAt: v.optional(v.number()),
  })
    .index("by_event", ["eventId"])
    .index("by_status_and_nextAttemptAt", ["status", "nextAttemptAt"])
    .index("by_loan", ["loanId"])
    .index("by_createdAt", ["createdAt"]),

  webhookEvents: defineTable({
    eventId: v.string(),
    kind: v.string(),
    receivedAt: v.number(),
  }).index("by_event", ["eventId"]),

  incidents: defineTable({
    workflow: v.string(),
    eventId: v.optional(v.string()),
    message: v.string(),
    createdAt: v.number(),
    resolvedAt: v.optional(v.number()),
  })
    .index("by_workflow", ["workflow"])
    .index("by_event", ["eventId"]),

  auditLog: defineTable({
    actorId: v.id("users"),
    action: v.string(),
    targetType: v.string(),
    targetId: v.string(),
    detail: v.optional(v.string()),
    at: v.number(),
  }).index("by_at", ["at"]),
});
