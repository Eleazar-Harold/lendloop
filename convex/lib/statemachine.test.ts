import { describe, expect, test } from "vitest";
import { TRANSITIONS, assertTransition, canTransition } from "./statemachine.js";
import type { LoanStatus } from "./policy.js";

const STATUSES: LoanStatus[] = [
  "pending",
  "approved",
  "declined",
  "active",
  "returned",
  "cancelled",
];

const ALLOWED: Array<[LoanStatus, LoanStatus]> = [
  ["pending", "approved"],
  ["pending", "declined"],
  ["pending", "cancelled"],
  ["approved", "active"],
  ["approved", "cancelled"],
  ["active", "returned"],
];

describe("statemachine.allows exactly the documented transitions", () => {
  test.each(
    STATUSES.flatMap((from) =>
      STATUSES.map((to) => [from, to] as [LoanStatus, LoanStatus]),
    ),
  )("%s -> %s", (from, to) => {
    const expected = ALLOWED.some(([a, b]) => a === from && b === to);
    expect(canTransition(from, to)).toBe(expected);
  });

  test("the table is frozen so it cannot be mutated at runtime", () => {
    expect(Object.isFrozen(TRANSITIONS)).toBe(true);
    expect(TRANSITIONS.returned).toHaveLength(0);
  });

  test("rewinds are rejected loudly", () => {
    expect(() => assertTransition("returned", "pending")).toThrow(
      "INVALID_TRANSITION:returned->pending",
    );
    expect(() => assertTransition("cancelled", "approved")).toThrow(
      "INVALID_TRANSITION:cancelled->approved",
    );
  });

  test("legal transitions pass the assertion", () => {
    expect(() => assertTransition("pending", "approved")).not.toThrow();
    expect(() => assertTransition("active", "returned")).not.toThrow();
  });
});
