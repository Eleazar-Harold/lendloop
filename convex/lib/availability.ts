import type { MutationCtx, QueryCtx } from "../_generated/server.js";
import type { Doc, Id } from "../_generated/dataModel.js";
import { utcToday } from "./ids.js";

type AnyCtx = QueryCtx | MutationCtx;

export type Availability = { availableNow: boolean; busyUntil: string | null };

/** One scan covers a whole board page; past this a page falls back to point queries. */
const OPEN_SCAN_LIMIT = 1000;

/**
 * Availability is derived from loans, never stored: a cached boolean goes stale
 * the moment a cron lags. Overlap is filtered in memory because Convex has no
 * index that spans both ends of a booking.
 */
function summarize(loans: Doc<"loans">[], today: string): Availability {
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

/** Only current and future bookings can affect a listing, so the scan is boundable. */
async function openLoans(ctx: AnyCtx, today: string) {
  const approved = await ctx.db
    .query("loans")
    .withIndex("by_status_and_end", (q) =>
      q.eq("status", "approved").gte("endDate", today),
    )
    .take(OPEN_SCAN_LIMIT);
  const active = await ctx.db
    .query("loans")
    .withIndex("by_status_and_end", (q) =>
      q.eq("status", "active").gte("endDate", today),
    )
    .take(OPEN_SCAN_LIMIT);
  return {
    loans: [...approved, ...active],
    truncated:
      approved.length === OPEN_SCAN_LIMIT || active.length === OPEN_SCAN_LIMIT,
  };
}

/**
 * Availability for a page of listings in two scans instead of two queries per
 * listing. A truncated scan is completed with point queries, so a busy tool can
 * never be reported free.
 */
export async function availabilityByTool(
  ctx: AnyCtx,
  toolIds: Id<"tools">[],
  today: string = utcToday(),
): Promise<Record<string, Availability>> {
  const wanted = new Set<string>(toolIds);
  const grouped = new Map<string, Doc<"loans">[]>();
  const { loans, truncated } = await openLoans(ctx, today);
  for (const loan of loans) {
    if (!wanted.has(loan.toolId)) continue;
    const bucket = grouped.get(loan.toolId);
    if (bucket) bucket.push(loan);
    else grouped.set(loan.toolId, [loan]);
  }

  const result: Record<string, Availability> = {};
  for (const toolId of toolIds) {
    const bucket = grouped.get(toolId);
    result[toolId] = bucket
      ? summarize(bucket, today)
      : truncated
        ? summarize(await openLoansFor(ctx, toolId), today)
        : summarize([], today);
  }
  return result;
}

async function openLoansFor(ctx: AnyCtx, toolId: Id<"tools">) {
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
