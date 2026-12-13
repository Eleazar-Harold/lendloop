import type { Id } from "../_generated/dataModel.js";

export type Role = "user" | "admin";
type ToolStatus = "active" | "removed";
type LoanStatus =
  | "pending"
  | "approved"
  | "declined"
  | "active"
  | "returned"
  | "cancelled";

export type Actor = { userId: Id<"users">; role: Role };

export type Action =
  | "tool.create"
  | "tool.update"
  | "tool.remove"
  | "loan.request"
  | "loan.decide"
  | "loan.markPickedUp"
  | "loan.markReturned"
  | "loan.cancel"
  | "admin.removeListing"
  | "admin.viewAllLoans"
  | "admin.setTrusted"
  | "admin.readAutomation"
  | "admin.requeueEvent";

export type Resource =
  | { kind: "none" }
  | { kind: "tool"; ownerId: Id<"users">; status: ToolStatus }
  | {
      kind: "loan";
      ownerId: Id<"users">;
      borrowerId: Id<"users">;
      status: LoanStatus;
    };

export type DenyCode =
  | "not_owner"
  | "not_borrower"
  | "not_participant"
  | "admin_only"
  | "own_tool"
  | "tool_removed"
  | "loan_not_decidable"
  | "loan_not_pickable"
  | "loan_not_returnable"
  | "loan_not_cancellable";

export type Decision = { allowed: true } | { allowed: false; code: DenyCode };

const ALLOW: Decision = { allowed: true };
const deny = (code: DenyCode): Decision => ({ allowed: false, code });

/**
 * The single authorization decision point. Pure: no DB, no context, no I/O.
 * Anything not explicitly allowed here is denied, so a new action without a
 * decision fails the exhaustiveness test in policy.test.ts.
 */
export function decide(
  actor: Actor,
  action: Action,
  resource: Resource,
): Decision {
  switch (action) {
    case "tool.create":
      return ALLOW;

    case "tool.update":
    case "tool.remove":
      if (resource.kind !== "tool") return deny("not_owner");
      if (resource.status !== "active") return deny("tool_removed");
      if (actor.role === "admin") return ALLOW;
      return resource.ownerId === actor.userId ? ALLOW : deny("not_owner");

    case "loan.request":
      if (resource.kind !== "tool") return deny("not_owner");
      if (resource.status !== "active") return deny("tool_removed");
      return resource.ownerId === actor.userId ? deny("own_tool") : ALLOW;

    case "loan.decide":
      if (resource.kind !== "loan") return deny("not_participant");
      if (resource.ownerId !== actor.userId) return deny("not_owner");
      if (resource.status !== "pending") return deny("loan_not_decidable");
      return ALLOW;

    case "loan.markPickedUp":
      if (resource.kind !== "loan") return deny("not_participant");
      if (!isParticipant(actor, resource)) return deny("not_participant");
      if (resource.status !== "approved") return deny("loan_not_pickable");
      return ALLOW;

    case "loan.markReturned":
      if (resource.kind !== "loan") return deny("not_participant");
      if (!isParticipant(actor, resource)) return deny("not_participant");
      if (resource.status !== "active") return deny("loan_not_returnable");
      return ALLOW;

    case "loan.cancel":
      if (resource.kind !== "loan") return deny("not_participant");
      if (resource.borrowerId !== actor.userId) return deny("not_borrower");
      if (resource.status !== "pending" && resource.status !== "approved") {
        return deny("loan_not_cancellable");
      }
      return ALLOW;

    case "admin.removeListing":
    case "admin.viewAllLoans":
    case "admin.setTrusted":
    case "admin.readAutomation":
    case "admin.requeueEvent":
      return actor.role === "admin" ? ALLOW : deny("admin_only");
  }
}

function isParticipant(
  actor: Actor,
  loan: { ownerId: Id<"users">; borrowerId: Id<"users"> },
): boolean {
  return actor.userId === loan.ownerId || actor.userId === loan.borrowerId;
}

export const ALL_ACTIONS: readonly Action[] = [
  "tool.create",
  "tool.update",
  "tool.remove",
  "loan.request",
  "loan.decide",
  "loan.markPickedUp",
  "loan.markReturned",
  "loan.cancel",
  "admin.removeListing",
  "admin.viewAllLoans",
  "admin.setTrusted",
  "admin.readAutomation",
  "admin.requeueEvent",
];
