import type { MutationCtx, QueryCtx } from "../_generated/server.js";
import type { Actor } from "./policy.js";
import { fail } from "./errors.js";

type AnyCtx = QueryCtx | MutationCtx;

function canWrite(ctx: AnyCtx): ctx is MutationCtx {
  return "insert" in ctx.db;
}

function adminEmails(): string[] {
  return (process.env.LENDLOOP_ADMIN_EMAILS ?? "")
    .split(",")
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean);
}

/**
 * Identity -> users row. Reads never write: a query run before the client calls
 * users.ensure returns null instead of throwing, so the UI can show a spinner.
 * Mutations provision the row just in time, promoting from LENDLOOP_ADMIN_EMAILS.
 */
export async function getActor(ctx: AnyCtx): Promise<Actor | null> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) return null;

  const existing = await ctx.db
    .query("users")
    .withIndex("by_token", (q) => q.eq("tokenIdentifier", identity.tokenIdentifier))
    .unique();
  if (existing) {
    return { userId: existing._id, role: existing.role };
  }
  if (!canWrite(ctx)) return null;

  const email = identity.email ?? `${identity.subject}@unknown.local`;
  const role = adminEmails().includes(email.toLowerCase()) ? "admin" : "user";
  const userId = await ctx.db.insert("users", {
    tokenIdentifier: identity.tokenIdentifier,
    clerkUserId: identity.subject,
    displayName: identity.name?.trim() || email.split("@")[0],
    email,
    role,
    trustedLender: false,
    createdAt: Date.now(),
  });
  return { userId, role };
}

export async function requireActor(ctx: AnyCtx): Promise<Actor> {
  const actor = await getActor(ctx);
  if (!actor) fail("UNAUTHENTICATED", "sign in to continue");
  return actor;
}

export async function requireAdmin(ctx: AnyCtx): Promise<Actor> {
  const actor = await requireActor(ctx);
  if (actor.role !== "admin") fail("FORBIDDEN", "admin_only");
  return actor;
}

export async function currentUser(ctx: AnyCtx) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) return null;
  return ctx.db
    .query("users")
    .withIndex("by_token", (q) => q.eq("tokenIdentifier", identity.tokenIdentifier))
    .unique();
}
