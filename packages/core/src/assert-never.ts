// SPDX-License-Identifier: AGPL-3.0-only
import { InvariantViolationError } from "./invariant-violation-error";

/**
 * Exhaustiveness guard for `switch` statements over unions: the compiler errors if a case is missing,
 * and it throws if an unexpected value shows up at runtime anyway.
 */
export function assertNever(value: never): never {
  throw new InvariantViolationError("unexpected_value", `Unexpected value: ${JSON.stringify(value)}`);
}
