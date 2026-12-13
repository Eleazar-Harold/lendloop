"use client";

import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { relativeTime } from "../lib/format";

/**
 * Bonus: the per-loan automation trail, in the borrower's words.
 * "Reminder sent 2 days ago" is derived from the reminders/outbox rows, never
 * from a stored string, so it stays true after a retry.
 */
export function LoanActivity({ loanId }: { loanId: Id<"loans"> }) {
  const activity = useQuery(api.loans.activity, { loanId });
  if (!activity) return null;

  const reminder = activity.reminders[0];
  const event = activity.events[0];

  if (!reminder && !event) {
    return <span className="small muted">No automation yet</span>;
  }

  return (
    <span className="small muted">
      {reminder
        ? `Reminder ${reminder.status} ${relativeTime(reminder.deliveredAt ?? reminder.issuedAt)}`
        : `Last event ${event.type} ${event.status} ${relativeTime(event.deliveredAt ?? event.createdAt)}`}
      {event?.status === "dead" && <span className="badge status-dead">Automation failed</span>}
    </span>
  );
}
