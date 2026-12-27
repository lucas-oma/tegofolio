// SPDX-License-Identifier: AGPL-3.0-only
import { Decimal, parseCurrencyCode, parseIsoDate } from "@tego/core";
import { describe, expect, it } from "vitest";

import { findPriceIndexOn, loadPriceIndex } from "./price-index";

const day = (value: string) => {
  const parsed = parseIsoDate(value);
  if (!parsed.ok) throw new Error(value);
  return parsed.value;
};
const load = async (code: string) => {
  const currency = parseCurrencyCode(code);
  if (!currency.ok) throw new Error(code);
  return loadPriceIndex(currency.value);
};

describe("findPriceIndexOn", () => {
  const index = {
    months: [
      { month: "2025-12", value: new Decimal("100") },
      { month: "2026-02", value: new Decimal("102") },
    ],
  };
  const find = (date: string) => findPriceIndexOn(index, day(date))?.toString();

  it("uses the month's own figure, or the last one published before it", () => {
    expect(find("2025-12-31")).toBe("100");
    expect(find("2026-01-01")).toBe("100");
    expect(find("2026-02-01")).toBe("102");
    expect(find("2026-05-31")).toBe("102");
  });

  it("knows nothing before the first month, or long after the last one", () => {
    expect(find("2025-11-30")).toBeUndefined();
    expect(find("2026-06-01")).toBeUndefined();
  });
});

describe("the packs' price indexes", () => {
  it("has the official figures for the US dollar", async () => {
    const index = await load("USD");
    // From the BLS's own table: December 2019 and December 2020, 1.4% apart.
    expect(index?.months.find(({ month }) => month === "2019-12")?.value.toString()).toBe("256.974");
    expect(index?.months.find(({ month }) => month === "2020-12")?.value.toString()).toBe("260.474");
  });

  it("has the figures for the guaraní, with who must be credited and asked", async () => {
    const index = await load("PYG");
    const find = (wanted: string) => index?.months.find(({ month }) => month === wanted)?.value;
    // December 2022 against December 2021: 8.1%.
    expect(
      find("2022-12")
        ?.dividedBy(find("2021-12") ?? 1)
        .minus(1)
        .toFixed(3),
    ).toBe("0.081");
    expect(index?.publisher).toContain("International Monetary Fund");
    expect(index?.source.note).toContain("copyright@imf.org");
  });

  it("has none for a currency without one", async () => {
    expect(await load("EUR")).toBeUndefined();
  });
});
