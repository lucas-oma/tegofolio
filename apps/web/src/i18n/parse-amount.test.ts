// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from "vitest";

import { parseAmount } from "./parse-amount";

describe("parseAmount", () => {
  it("reads amounts in the visitor's language", () => {
    expect(parseAmount("300.000.000", "PYG", "es-PY")).toMatchObject({ currency: "PYG" });
    expect(parseAmount("1,250.50", "USD", "en-US")).toMatchObject({ currency: "USD" });
    expect(parseAmount("  ", "PYG", "es-PY")).toBeUndefined();
  });

  it.each(["abc", "-5", "100,5", "1".repeat(16)])("rejects %s in guaraníes", (text) => {
    expect(parseAmount(text, "PYG", "es-PY")).toBe("invalid");
  });
});
