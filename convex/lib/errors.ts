import { ConvexError } from "convex/values";
import type { DenyCode, Decision } from "./policy.js";

type ErrorCode =
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "INVALID_ARGUMENT"
  | "INVALID_TRANSITION"
  | "NOT_FOUND"
  | "CONFLICT"
  | "LIMIT_REACHED"
  | "INTERNAL";

type ErrorPayload = { code: ErrorCode; detail?: DenyCode | string };

export function fail(code: ErrorCode, detail?: DenyCode | string): never {
  throw new ConvexError<ErrorPayload>({ code, detail });
}

export function assertAllowed(decision: Decision): void {
  if (!decision.allowed) fail("FORBIDDEN", decision.code);
}
