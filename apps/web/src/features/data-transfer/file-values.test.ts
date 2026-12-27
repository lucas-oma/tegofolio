// SPDX-License-Identifier: AGPL-3.0-only
import { assert, integer, property } from "fast-check";
import { describe, expect, it } from "vitest";

import { guessDateOrder, guessDecimalSeparator, readFileDate, readFileNumber } from "./file-values";

describe("dates in a file", () => {
  it("reads the usual ways to write them", () => {
    expect(readFileDate("2026-02-01", "day_first")).toBe("2026-02-01");
    expect(readFileDate("2026/2/1", "month_first")).toBe("2026-02-01");
    expect(readFileDate("20260201", "day_first")).toBe("2026-02-01");
    expect(readFileDate("01/02/2026", "day_first")).toBe("2026-02-01");
    expect(readFileDate("01/02/2026", "month_first")).toBe("2026-01-02");
    expect(readFileDate("1.2.26", "day_first")).toBe("2026-02-01");
    expect(readFileDate("2026-02-01T10:30:00Z", "day_first")).toBe("2026-02-01");
    expect(readFileDate("01/02/2026 10:30", "day_first")).toBe("2026-02-01");
  });

  it("refuses days that don't exist and anything else", () => {
    for (const value of ["31/02/2026", "13/13/2026", "yesterday", "", "1/2", "2026-02-01-03"]) {
      expect(readFileDate(value, "day_first")).toBeUndefined();
    }
  });

  it("knows the order only when the dates prove it", () => {
    expect(guessDateOrder(["01/02/2026", "25/02/2026"])).toBe("day_first");
    expect(guessDateOrder(["01/02/2026", "02/25/2026"])).toBe("month_first");
    expect(guessDateOrder(["01/02/2026", "03/04/2026"])).toBeUndefined();
    // The same either way.
    expect(guessDateOrder(["2026-02-01", "05/05/2026", ""])).toBe("day_first");
  });
});

describe("numbers in a file", () => {
  it("reads both styles, with symbols, codes, signs and percentages", () => {
    const comma = (value: string) => readFileNumber(value, ",");
    const dot = (value: string) => readFileNumber(value, ".");
    expect(comma("1.234,50")).toEqual({ value: "1234.50", isNegative: false });
    expect(dot("1,234.50")).toEqual({ value: "1234.50", isNegative: false });
    expect(comma("Gs. 1.000.000")).toEqual({ value: "1000000", isNegative: false });
    expect(dot("USD 12.5")).toEqual({ value: "12.5", isNegative: false });
    expect(comma("9,5 %")).toEqual({ value: "9.5", isNegative: false });
    expect(dot("-$1,234.50")).toEqual({ value: "1234.50", isNegative: true });
    expect(dot("(1,234.50)")).toEqual({ value: "1234.50", isNegative: true });
    expect(dot("100-")).toEqual({ value: "100", isNegative: true });
    expect(dot("+7")).toEqual({ value: "7", isNegative: false });
  });

  it("never misreads one style as the other", () => {
    expect(readFileNumber("1.234,50", ".")).toBeUndefined();
    expect(readFileNumber("1,234.50", ",")).toBeUndefined();
    expect(readFileNumber("1.5", ",")).toBeUndefined();
    for (const value of ["", "abc", "1e5", "1-2", "12 abc 3"])
      expect(readFileNumber(value, ".")).toBeUndefined();
  });

  it("knows the decimal separator only when the numbers prove it", () => {
    expect(guessDecimalSeparator(["1.234,50"])).toBe(",");
    expect(guessDecimalSeparator(["10.5", "1.234"])).toBe(".");
    // A thousand and something, or one and something.
    expect(guessDecimalSeparator(["1.234"])).toBeUndefined();
    expect(guessDecimalSeparator(["100", "", "25"])).toBe(".");
    expect(guessDecimalSeparator(["1.234,5", "1,234.5"])).toBeUndefined();
  });

  it("reads back any amount written in either style", () => {
    assert(
      property(integer({ min: 0, max: 10 ** 12 }), integer({ min: 0, max: 99 }), (whole, cents) => {
        const fraction = String(cents).padStart(2, "0");
        const grouped = (separator: string) => String(whole).replace(/\B(?=(\d{3})+$)/g, separator);
        const expected = { value: `${whole}.${fraction}`, isNegative: false };
        expect(readFileNumber(`${grouped(".")},${fraction}`, ",")).toEqual(expected);
        expect(readFileNumber(`${grouped(",")}.${fraction}`, ".")).toEqual(expected);
      }),
    );
  });
});
