// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from "vitest";

import {
  addBusinessDays,
  adjustDate,
  countBusinessDays,
  createBusinessDayCalendar,
  isBusinessDay,
} from "./business-day-calendar";
import { InvariantViolationError } from "./invariant-violation-error";
import { parseIsoDate, type IsoDate } from "./iso-date";

function d(value: string): IsoDate {
  const parsed = parseIsoDate(value);
  if (!parsed.ok) throw new Error(value);
  return parsed.value;
}

// Paraguay, 2026: 12 June (Fri, Chaco Peace), 22 June (Mon, Constitution Oath, moved by decree),
// 15 August (Sat), 29 September (Tue).
const paraguay2026 = createBusinessDayCalendar({
  weekendDays: [6, 7],
  holidays: [d("2026-06-12"), d("2026-06-22"), d("2026-08-15"), d("2026-09-29")],
});

describe("business days", () => {
  it("knows weekends and holidays", () => {
    expect(isBusinessDay(paraguay2026, d("2026-06-11"))).toBe(true);
    expect(isBusinessDay(paraguay2026, d("2026-06-12"))).toBe(false); // holiday
    expect(isBusinessDay(paraguay2026, d("2026-06-13"))).toBe(false); // Saturday
  });

  it("adjusts with each convention", () => {
    // Friday 12 June is a holiday, followed by the weekend.
    expect(adjustDate(d("2026-06-12"), "none", paraguay2026)).toBe("2026-06-12");
    expect(adjustDate(d("2026-06-12"), "following", paraguay2026)).toBe("2026-06-15");
    expect(adjustDate(d("2026-06-12"), "preceding", paraguay2026)).toBe("2026-06-11");
    // Sunday 21 June → Monday 22 is a holiday too → Tuesday 23.
    expect(adjustDate(d("2026-06-21"), "following", paraguay2026)).toBe("2026-06-23");
    // A business day never moves.
    expect(adjustDate(d("2026-06-11"), "modified_following", paraguay2026)).toBe("2026-06-11");
  });

  it("modified conventions stay within the month", () => {
    // Saturday 31 October 2026: following would cross into November, so modified following goes back.
    expect(adjustDate(d("2026-10-31"), "following", paraguay2026)).toBe("2026-11-02");
    expect(adjustDate(d("2026-10-31"), "modified_following", paraguay2026)).toBe("2026-10-30");
    // Sunday 1 November: preceding would cross into October, so modified preceding goes forward.
    expect(adjustDate(d("2026-11-01"), "preceding", paraguay2026)).toBe("2026-10-30");
    expect(adjustDate(d("2026-11-01"), "modified_preceding", paraguay2026)).toBe("2026-11-02");
  });

  it("adds and counts business days", () => {
    expect(addBusinessDays(d("2026-06-11"), 1, paraguay2026)).toBe("2026-06-15");
    expect(addBusinessDays(d("2026-06-15"), -1, paraguay2026)).toBe("2026-06-11");
    // [8 Jun, 15 Jun): Mon–Thu are business days, Fri 12 is a holiday.
    expect(countBusinessDays(d("2026-06-08"), d("2026-06-15"), paraguay2026)).toBe(4);
    expect(countBusinessDays(d("2026-06-15"), d("2026-06-08"), paraguay2026)).toBe(-4);
  });

  it("rejects a weekend day outside 1–7", () => {
    expect(() => createBusinessDayCalendar({ weekendDays: [0], holidays: [] })).toThrow(
      InvariantViolationError,
    );
  });

  it("rejects a calendar without business days", () => {
    expect(() => createBusinessDayCalendar({ weekendDays: [1, 2, 3, 4, 5, 6, 7], holidays: [] })).toThrow(
      InvariantViolationError,
    );
  });
});
