// SPDX-License-Identifier: AGPL-3.0-only

/**
 * An expected, user-recoverable failure. `code` is `snake_case` and maps to the i18n key
 * `errors.<code>`; `details` carries the values a message needs (never PII in logs).
 */
export type DomainError<Code extends string = string> = {
  readonly code: Code;
  readonly details?: Readonly<Record<string, unknown>>;
};
