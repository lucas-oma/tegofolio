// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from "vitest";

import { getBusinessDate } from "./business-date";

describe("getBusinessDate", () => {
  it("uses the business time zone, not UTC", () => {
    const now = new Date("2026-11-16T02:00:00Z");
    expect(getBusinessDate({ now, timeZone: "America/Asuncion" })).toBe("2026-11-15");
    expect(getBusinessDate({ now, timeZone: "UTC" })).toBe("2026-11-16");
  });

  it("handles year boundaries", () => {
    expect(getBusinessDate({ now: new Date("2027-01-01T01:30:00Z"), timeZone: "America/Asuncion" })).toBe(
      "2026-12-31",
    );
  });
});
