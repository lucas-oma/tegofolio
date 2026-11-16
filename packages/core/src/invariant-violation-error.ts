// SPDX-License-Identifier: AGPL-3.0-only

/**
 * Thrown when code breaks an invariant that callers are responsible for (e.g. adding amounts in
 * different currencies). This signals a bug, not a user error, so it isn't returned as a `Result`.
 */
export class InvariantViolationError extends Error {
  /** Stable `snake_case` code identifying the violated invariant. */
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "InvariantViolationError";
    this.code = code;
  }
}
