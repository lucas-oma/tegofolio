// SPDX-License-Identifier: AGPL-3.0-only
import { parseIsoDate } from "@tego/core";
import { describe, expect, it } from "vitest";

import { getPeriodStart, parsePerformanceOptions, riskFreeRateSchema } from "./performance-options";

describe("the performance page's options", () => {
  it("falls back to the first ones when the address has none or others", () => {
    expect(parsePerformanceOptions({})).toEqual({ period: "twelve_months", by: "product" });
    expect(parsePerformanceOptions({ period: "all", by: ["type"] })).toEqual({
      period: "all",
      by: "product",
    });
  });

  it("starts a period at the end of the day before it", () => {
    const today = parseIsoDate("2026-12-26");
    if (!today.ok) throw new Error("date");
    expect(getPeriodStart("this_year", today.value)).toBe("2025-12-31");
    expect(getPeriodStart("twelve_months", today.value)).toBe("2025-12-26");
    expect(getPeriodStart("all", today.value)).toBeUndefined();
  });

  it("reads a typed percentage with a point or a comma", () => {
    expect(riskFreeRateSchema.safeParse(" 4,5 ").data).toBe("4.5");
    expect(
      ["", "-1", "4.5%", "100", ["4"]].map((value) => riskFreeRateSchema.safeParse(value).success),
    ).toEqual([false, false, false, false, false]);
  });
});
