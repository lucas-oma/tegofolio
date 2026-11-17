// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from "vitest";

import { parseLocalizedDecimal } from "./parse-localized-decimal";

describe("parseLocalizedDecimal", () => {
  it("reads Paraguayan Spanish input (dot thousands, comma decimals)", () => {
    expect(parseLocalizedDecimal("300.000.000", "es-PY")).toBe("300000000");
    expect(parseLocalizedDecimal("1.250,50", "es-PY")).toBe("1250.50");
    expect(parseLocalizedDecimal(" 9,5 ", "es-PY")).toBe("9.5");
    expect(parseLocalizedDecimal("₲ 5.000", "es-PY")).toBe("5000");
  });

  it("reads US English input (comma thousands, dot decimals)", () => {
    expect(parseLocalizedDecimal("50,000.25", "en-US")).toBe("50000.25");
  });

  it("rejects anything that isn't a plain non-negative number", () => {
    for (const input of ["", "abc", "1,2,3", "-5", "1.2.3,4,5", "1e5"]) {
      expect(parseLocalizedDecimal(input, "es-PY")).toBeUndefined();
    }
  });
});
