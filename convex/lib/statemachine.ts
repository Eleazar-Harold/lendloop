import type { LoanStatus } from "./policy.js";

/** Allowed loan transitions. Anything not listed is rejected by assertTransition. */
export const TRANSITIONS: Readonly<Record<LoanStatus, readonly LoanStatus[]>> =
  Object.freeze({
    pending: ["approved", "declined", "cancelled"],
    approved: ["active", "cancelled"],
    active: ["returned"],
    declined: [],
    returned: [],
    cancelled: [],
  });

export function canTransition(from: LoanStatus, to: LoanStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

export function assertTransition(from: LoanStatus, to: LoanStatus): void {
  if (!canTransition(from, to)) {
    throw new Error(`INVALID_TRANSITION:${from}->${to}`);
  }
}
