import { v } from "convex/values";
import { mutation, query } from "./_generated/server.js";
import { requireActor } from "./lib/auth.js";
import { assertAllowed, fail } from "./lib/errors.js";
import { decide } from "./lib/policy.js";
import { availabilityFor } from "./lib/availability.js";
import { utcToday } from "./lib/ids.js";

export const categoryValidator = v.union(
  v.literal("power_tools"),
  v.literal("garden"),
  v.literal("camping"),
  v.literal("kitchen"),
  v.literal("sports"),
  v.literal("other"),
);

export const conditionValidator = v.union(
  v.literal("new"),
  v.literal("good"),
  v.literal("fair"),
  v.literal("worn"),
);

const NAME_MIN = 3;
const NAME_MAX = 80;
const DESCRIPTION_MAX = 500;
const BOARD_LIMIT = 50;

function cleanName(raw: string): string {
  const name = raw.trim().replace(/\s+/g, " ");
  if (name.length < NAME_MIN || name.length > NAME_MAX) {
    fail("INVALID_ARGUMENT", `name must be ${NAME_MIN}-${NAME_MAX} characters`);
  }
  return name;
}

function cleanDescription(raw: string): string {
  const description = raw.trim();
  if (description.length > DESCRIPTION_MAX) {
    fail("INVALID_ARGUMENT", `description must be at most ${DESCRIPTION_MAX} characters`);
  }
  return description;
}

/** Public projection: no ownerId, no email, no Clerk identifiers. */
export const listPublic = query({
  args: { category: v.optional(categoryValidator) },
  handler: async (ctx, { category }) => {
    const today = utcToday();
    // Bounded because availability costs two indexed queries per listing.
    const tools = category
      ? await ctx.db
          .query("tools")
          .withIndex("by_status_and_category", (q) =>
            q.eq("status", "active").eq("category", category),
          )
          .take(BOARD_LIMIT)
      : await ctx.db
          .query("tools")
          .withIndex("by_status_and_category", (q) => q.eq("status", "active"))
          .take(BOARD_LIMIT);

    return Promise.all(
      tools.map(async (tool) => {
        const availability = await availabilityFor(ctx, tool._id, today);
        return {
          id: tool._id,
          name: tool.name,
          category: tool.category,
          condition: tool.condition,
          description: tool.description,
          ...availability,
        };
      }),
    );
  },
});

export const listMine = query({
  args: {},
  handler: async (ctx) => {
    const actor = await requireActor(ctx);
    const today = utcToday();
    const tools = await ctx.db
      .query("tools")
      .withIndex("by_owner", (q) => q.eq("ownerId", actor.userId))
      .collect();
    return Promise.all(
      tools.map(async (tool) => ({
        id: tool._id,
        name: tool.name,
        category: tool.category,
        condition: tool.condition,
        description: tool.description,
        status: tool.status,
        removedAt: tool.removedAt ?? null,
        ...(await availabilityFor(ctx, tool._id, today)),
      })),
    );
  },
});

export const create = mutation({
  args: {
    name: v.string(),
    category: categoryValidator,
    condition: conditionValidator,
    description: v.string(),
  },
  handler: async (ctx, args) => {
    const actor = await requireActor(ctx);
    assertAllowed(decide(actor, "tool.create", { kind: "none" }));
    const name = cleanName(args.name);
    const toolId = await ctx.db.insert("tools", {
      ownerId: actor.userId,
      name,
      category: args.category,
      condition: args.condition,
      description: cleanDescription(args.description),
      status: "active",
      createdAt: Date.now(),
    });
    return { toolId };
  },
});

export const update = mutation({
  args: {
    toolId: v.id("tools"),
    name: v.optional(v.string()),
    category: v.optional(categoryValidator),
    condition: v.optional(conditionValidator),
    description: v.optional(v.string()),
  },
  handler: async (ctx, { toolId, ...patch }) => {
    const actor = await requireActor(ctx);
    const tool = await ctx.db.get(toolId);
    if (!tool) fail("NOT_FOUND", "tool");
    assertAllowed(
      decide(actor, "tool.update", {
        kind: "tool",
        ownerId: tool.ownerId,
        status: tool.status,
      }),
    );
    await ctx.db.patch(toolId, {
      ...(patch.name !== undefined ? { name: cleanName(patch.name) } : {}),
      ...(patch.description !== undefined
        ? { description: cleanDescription(patch.description) }
        : {}),
      ...(patch.category !== undefined ? { category: patch.category } : {}),
      ...(patch.condition !== undefined ? { condition: patch.condition } : {}),
    });
  },
});

export const remove = mutation({
  args: { toolId: v.id("tools") },
  handler: async (ctx, { toolId }) => {
    const actor = await requireActor(ctx);
    const tool = await ctx.db.get(toolId);
    if (!tool) fail("NOT_FOUND", "tool");
    assertAllowed(
      decide(actor, "tool.remove", {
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
  },
});
