// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from "vitest";

import { toAuthErrorCode } from "./to-auth-error-code";

describe("toAuthErrorCode", () => {
  it("maps known auth failures to our codes and everything else to unexpected", () => {
    expect(toAuthErrorCode({ code: "INVALID_EMAIL_OR_PASSWORD", status: 401 })).toBe("invalid_credentials");
    expect(toAuthErrorCode({ code: "USER_ALREADY_EXISTS", status: 422 })).toBe("email_taken");
    expect(toAuthErrorCode({ code: "PASSWORD_TOO_SHORT", status: 400 })).toBe("weak_password");
    expect(toAuthErrorCode({ code: "ANYTHING", status: 429 })).toBe("rate_limited");
    expect(toAuthErrorCode({ code: "SOMETHING_NEW", status: 500 })).toBe("unexpected");
    expect(toAuthErrorCode({ status: 500 })).toBe("unexpected");
  });
});
