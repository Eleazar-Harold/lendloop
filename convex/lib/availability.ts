import type { MutationCtx, QueryCtx } from "../_generated/server.js";
import type { Id } from "../_generated/dataModel.js";
import { utcToday } from "./ids.js";

type AnyCtx = QueryCtx | MutationCtx;

export type Availability = { availableNow: boolean; busyUntil: string | null };

/**
 * Availability is derived from loans, never stored: a cached boolean goes stale
 * the moment a cron lags. Overlap is filtered in memory because Convex has no
 * composite range index — fine at this scale (see docs/04-production.md).
 */
export async function availabilityFor(
  ctx: AnyCtx,
  toolId: Id<"tools">,
  today: string = utcToday(),
): Promise<Availability> {
  const loans = await openLoansFor(ctx, toolId);
  const covering = loans.some(
    (loan) => loan.startDate <= today && today <= loan.endDate,
  );
  const busyUntil = loans.reduce<string | null>(
    (latest, loan) =>
      loan.endDate >= today && (latest === null || loan.endDate > latest)
        ? loan.endDate
        : latest,
    null,
  );
  return { availableNow: !covering, busyUntil };
}

export async function openLoansFor(ctx: AnyCtx, toolId: Id<"tools">) {
  const approved = await ctx.db
    .query("loans")
    .withIndex("by_tool_and_status", (q) =>
      q.eq("toolId", toolId).eq("status", "approved"),
    )
    .collect();
  const active = await ctx.db
    .query("loans")
    .withIndex("by_tool_and_status", (q) =>
      q.eq("toolId", toolId).eq("status", "active"),
    )
    .collect();
  return [...approved, ...active];
}

export async function hasOverlap(
  ctx: AnyCtx,
  toolId: Id<"tools">,
  startDate: string,
  endDate: string,
  excludeLoanId?: Id<"loans">,
): Promise<boolean> {
  const loans = await openLoansFor(ctx, toolId);
  return loans.some(
    (loan) =>
      loan._id !== excludeLoanId &&
      loan.startDate <= endDate &&
      loan.endDate >= startDate,
  );
}
