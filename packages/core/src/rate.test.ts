// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from "vitest";

import { Decimal } from "./decimal";
import { InvariantViolationError } from "./invariant-violation-error";
import { createRate, fromPercent, toPercent } from "./rate";

describe("Rate", () => {
  it("stores rates as fractions", () => {
    expect(createRate("0.095").toString()).toBe("0.095");
  });

  it("converts from and to percentages only at the edges", () => {
    expect(fromPercent("9.5").toString()).toBe("0.095");
    expect(toPercent(createRate("0.095")).toString()).toBe("9.5");
  });

  it("allows negative rates but rejects non-finite values", () => {
    expect(createRate("-0.005").isNegative()).toBe(true);
    expect(() => createRate(new Decimal(NaN))).toThrow(InvariantViolationError);
    expect(() => createRate(new Decimal(Infinity))).toThrow(InvariantViolationError);
  });
});
