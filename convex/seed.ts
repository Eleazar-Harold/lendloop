import { internalMutation } from "./_generated/server.js";
import type { Id } from "./_generated/dataModel.js";
import { utcToday } from "./lib/ids.js";

function dayOffset(days: number, from: string = utcToday()): string {
  const base = Date.parse(`${from}T00:00:00Z`);
  return new Date(base + days * 86_400_000).toISOString().slice(0, 10);
}

/**
 * Idempotent demo data. Safe to run repeatedly; keyed on seeded emails.
 * Usage: pnpm exec convex run seed:demo
 */
export const demo = internalMutation({
  args: {},
  handler: async (ctx) => {
    const people = [
      { email: "andre@lendloop.dev", name: "Andre Meyer", role: "user" as const, trusted: true },
      { email: "maya@lendloop.dev", name: "Maya Naidoo", role: "user" as const, trusted: false },
      { email: "jonas@lendloop.dev", name: "Jonas Kruger", role: "user" as const, trusted: false },
    ];

    const users: Record<string, Id<"users">> = {};
    for (const person of people) {
      const existing = await ctx.db
        .query("users")
        .withIndex("by_email", (q) => q.eq("email", person.email))
        .unique();
      users[person.email] =
        existing?._id ??
        (await ctx.db.insert("users", {
          tokenIdentifier: `seed|${person.email}`,
          clerkUserId: `seed_${person.email}`,
          displayName: person.name,
          email: person.email,
          role: person.role,
          trustedLender: person.trusted,
          createdAt: Date.now(),
        }));
    }

    const toolSpecs = [
      { key: "drill", owner: "andre@lendloop.dev", name: "Bosch hammer drill", category: "power_tools" as const, condition: "good" as const, description: "Corded hammer drill with a full bit set. Great for masonry." },
      { key: "ladder", owner: "andre@lendloop.dev", name: "6m aluminium ladder", category: "garden" as const, condition: "fair" as const, description: "Extension ladder, stable but heavy. Two people to move it." },
      { key: "tent", owner: "jonas@lendloop.dev", name: "4-person dome tent", category: "camping" as const, condition: "good" as const, description: "Sleeps four, two seasons. Includes groundsheet and pegs." },
      { key: "mixer", owner: "jonas@lendloop.dev", name: "KitchenAid stand mixer", category: "kitchen" as const, condition: "new" as const, description: "Bowl, whisk and dough hook. Please hand-wash the bowl." },
      { key: "badminton", owner: "maya@lendloop.dev", name: "Badminton set", category: "sports" as const, condition: "worn" as const, description: "Two rackets, net and four shuttles. Net has one repaired spot." },
    ];

    const tools: Record<string, Id<"tools">> = {};
    for (const spec of toolSpecs) {
      const ownerId = users[spec.owner];
      const existing = await ctx.db
        .query("tools")
        .withIndex("by_owner", (q) => q.eq("ownerId", ownerId))
        .collect();
      const match = existing.find((tool) => tool.name === spec.name);
      tools[spec.key] =
        match?._id ??
        (await ctx.db.insert("tools", {
          ownerId,
          name: spec.name,
          category: spec.category,
          condition: spec.condition,
          description: spec.description,
          status: "active",
          createdAt: Date.now(),
        }));
    }

    const loanSpecs = [
      { tool: "drill", borrower: "maya@lendloop.dev", start: dayOffset(3), end: dayOffset(5), status: "pending" as const },
      { tool: "tent", borrower: "maya@lendloop.dev", start: dayOffset(10), end: dayOffset(12), status: "approved" as const },
      { tool: "ladder", borrower: "maya@lendloop.dev", start: dayOffset(-5), end: dayOffset(-2), status: "active" as const },
      { tool: "mixer", borrower: "andre@lendloop.dev", start: dayOffset(-20), end: dayOffset(-18), status: "returned" as const },
    ];

    for (const spec of loanSpecs) {
      const toolId = tools[spec.tool];
      const tool = await ctx.db.get(toolId);
      if (!tool) continue;
      const borrowerId = users[spec.borrower];
      const existing = await ctx.db
        .query("loans")
        .withIndex("by_tool_and_status", (q) =>
          q.eq("toolId", toolId).eq("status", spec.status),
        )
        .collect();
      const duplicate = existing.some(
        (loan) => loan.startDate === spec.start && loan.endDate === spec.end,
      );
      if (duplicate) continue;
      const now = Date.now();
      await ctx.db.insert("loans", {
        toolId,
        ownerId: tool.ownerId,
        borrowerId,
        startDate: spec.start,
        endDate: spec.end,
        status: spec.status,
        requestedAt: now,
        decidedAt: spec.status === "pending" ? undefined : now,
        returnedAt: spec.status === "returned" ? now : undefined,
        createdAt: now,
      });
    }

    return { ok: true, users: Object.keys(users).length, tools: Object.keys(tools).length };
  },
});
