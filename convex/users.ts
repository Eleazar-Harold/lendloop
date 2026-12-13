import { v } from "convex/values";
import { mutation, query } from "./_generated/server.js";
import { currentUser, requireActor } from "./lib/auth.js";
import { fail } from "./lib/errors.js";

/** Provisions the users row on first authenticated call and returns the actor. */
export const ensure = mutation({
  args: {},
  handler: async (ctx) => {
    const actor = await requireActor(ctx);
    const user = await currentUser(ctx);
    if (!user) fail("INTERNAL", "user provisioning failed");
    return {
      userId: user._id,
      role: actor.role,
      trustedLender: user.trustedLender,
      displayName: user.displayName,
    };
  },
});

export const me = query({
  args: {},
  handler: async (ctx) => {
    const user = await currentUser(ctx);
    if (!user) return null;
    return {
      userId: user._id,
      role: user.role,
      trustedLender: user.trustedLender,
      displayName: user.displayName,
      email: user.email,
    };
  },
});
