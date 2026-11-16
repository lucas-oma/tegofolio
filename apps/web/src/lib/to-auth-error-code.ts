// SPDX-License-Identifier: AGPL-3.0-only
import { type AppErrorCode } from "../server/domain-error-mapping";

/**
 * Maps an auth failure (library error code or HTTP status) to one of our error codes, so the UI only
 * ever shows translated messages, never raw library text.
 */
export function toAuthErrorCode(error: {
  readonly code?: string | undefined;
  readonly status: number;
}): AppErrorCode {
  if (error.status === 429) return "rate_limited";
  if (error.code === undefined) return "unexpected";
  switch (error.code) {
    case "INVALID_EMAIL_OR_PASSWORD":
      return "invalid_credentials";
    case "USER_ALREADY_EXISTS":
    case "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL":
      return "email_taken";
    case "PASSWORD_TOO_SHORT":
      return "weak_password";
    default:
      return "unexpected";
  }
}
