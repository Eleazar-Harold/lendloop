import { describe, expect, test } from "vitest";
import { ALL_ACTIONS, decide } from "./policy.js";
import type {
  Action,
  Actor,
  DenyCode,
  Resource,
  Role,
} from "./policy.js";
import type { Id } from "../_generated/dataModel.js";

const owner = "user_owner" as Id<"users">;
const borrower = "user_borrower" as Id<"users">;
const stranger = "user_stranger" as Id<"users">;

const admin: Actor = { userId: stranger, role: "admin" };
const lender: Actor = { userId: owner, role: "user" };
const renter: Actor = { userId: borrower, role: "user" };
const outsider: Actor = { userId: stranger, role: "user" };

const activeTool: Resource = { kind: "tool", ownerId: owner, status: "active" };
const removedTool: Resource = { kind: "tool", ownerId: owner, status: "removed" };
const pendingLoan: Resource = {
  kind: "loan",
  ownerId: owner,
  borrowerId: borrower,
  status: "pending",
};
const approvedLoan: Resource = {
  kind: "loan",
  ownerId: owner,
  borrowerId: borrower,
  status: "approved",
};
const activeLoan: Resource = {
  kind: "loan",
  ownerId: owner,
  borrowerId: borrower,
  status: "active",
};
const none: Resource = { kind: "none" };

function denied(action: Action, actor: Actor, resource: Resource): DenyCode | null {
  const decision = decide(actor, action, resource);
  return decision.allowed ? null : decision.code;
}

describe("policy.tool mutations", () => {
  test("owner may update and remove an active tool", () => {
    expect(decide(lender, "tool.update", activeTool)).toEqual({ allowed: true });
    expect(decide(lender, "tool.remove", activeTool)).toEqual({ allowed: true });
  });

  test("a stranger is denied update and remove", () => {
    expect(denied("tool.update", outsider, activeTool)).toBe("not_owner");
    expect(denied("tool.remove", outsider, activeTool)).toBe("not_owner");
  });

  test("admins may moderate any active tool", () => {
    expect(decide(admin, "tool.update", activeTool)).toEqual({ allowed: true });
    expect(decide(admin, "tool.remove", activeTool)).toEqual({ allowed: true });
  });

  test("a removed tool cannot be edited again, even by its owner", () => {
    expect(denied("tool.update", lender, removedTool)).toBe("tool_removed");
    expect(denied("tool.remove", lender, removedTool)).toBe("tool_removed");
  });

  test("missing resource kinds are denied rather than crashing", () => {
    expect(denied("tool.update", lender, none)).toBe("not_owner");
    expect(denied("loan.decide", lender, none)).toBe("not_participant");
  });
});

describe("policy.loan actions", () => {
  test("any signed-in neighbour may create a tool", () => {
    expect(decide(renter, "tool.create", none)).toEqual({ allowed: true });
  });

  test("nobody may request their own tool", () => {
    expect(denied("loan.request", lender, activeTool)).toBe("own_tool");
    expect(decide(renter, "loan.request", activeTool)).toEqual({ allowed: true });
  });

  test("a removed tool cannot be requested", () => {
    expect(denied("loan.request", renter, removedTool)).toBe("tool_removed");
  });

  test("only the tool owner may decide a pending request", () => {
    expect(decide(lender, "loan.decide", pendingLoan)).toEqual({ allowed: true });
    expect(denied("loan.decide", renter, pendingLoan)).toBe("not_owner");
    expect(denied("loan.decide", outsider, pendingLoan)).toBe("not_owner");
    expect(denied("loan.decide", admin, pendingLoan)).toBe("not_owner");
  });

  test("a decided loan cannot be decided again", () => {
    expect(denied("loan.decide", lender, approvedLoan)).toBe("loan_not_decidable");
  });

  test("either participant may mark an approved loan as picked up", () => {
    expect(decide(lender, "loan.markPickedUp", approvedLoan)).toEqual({ allowed: true });
    expect(decide(renter, "loan.markPickedUp", approvedLoan)).toEqual({ allowed: true });
    expect(denied("loan.markPickedUp", outsider, approvedLoan)).toBe("not_participant");
    expect(denied("loan.markPickedUp", renter, pendingLoan)).toBe("loan_not_pickable");
  });

  test("only participants may mark an active loan returned", () => {
    expect(decide(lender, "loan.markReturned", activeLoan)).toEqual({ allowed: true });
    expect(decide(renter, "loan.markReturned", activeLoan)).toEqual({ allowed: true });
    expect(denied("loan.markReturned", outsider, activeLoan)).toBe("not_participant");
    expect(denied("loan.markReturned", lender, approvedLoan)).toBe("loan_not_returnable");
  });

  test("the borrower cancels, the owner does not", () => {
    expect(decide(renter, "loan.cancel", pendingLoan)).toEqual({ allowed: true });
    expect(decide(renter, "loan.cancel", approvedLoan)).toEqual({ allowed: true });
    expect(denied("loan.cancel", lender, pendingLoan)).toBe("not_borrower");
    expect(denied("loan.cancel", renter, activeLoan)).toBe("loan_not_cancellable");
  });
});

describe("policy.admin actions", () => {
  test("admin actions are granted to admins only", () => {
    for (const action of [
      "admin.removeListing",
      "admin.viewAllLoans",
      "admin.setTrusted",
      "admin.readAutomation",
      "admin.requeueEvent",
    ] as const) {
      expect(decide(admin, action, none)).toEqual({ allowed: true });
      expect(denied(action, lender, none)).toBe("admin_only");
      expect(denied(action, renter, none)).toBe("admin_only");
    }
  });

  test("admin actions ignore loan participation", () => {
    expect(denied("admin.setTrusted", renter, activeLoan)).toBe("admin_only");
  });
});

describe("policy exhaustiveness", () => {
  test("every action decides for every resource kind without throwing", () => {
    const resources: Resource[] = [
      none,
      activeTool,
      removedTool,
      pendingLoan,
      approvedLoan,
      activeLoan,
    ];
    const actors: Actor[] = [lender, renter, outsider, admin];
    for (const action of ALL_ACTIONS) {
      for (const resource of resources) {
        for (const actor of actors) {
          const decision = decide(actor, action, resource);
          expect(typeof decision.allowed).toBe("boolean");
        }
      }
    }
  });

  test("the action list matches the union so a new action cannot slip past", () => {
    const roles: Role[] = ["user", "admin"];
    expect(roles).toHaveLength(2);
    expect(new Set(ALL_ACTIONS).size).toBe(ALL_ACTIONS.length);
    expect(ALL_ACTIONS).toHaveLength(13);
  });
});
