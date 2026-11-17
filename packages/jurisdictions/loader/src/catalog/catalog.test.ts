// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from "vitest";

import {
  getInstrumentAliasLabel,
  getProviderLabel,
  listInstrumentAliases,
  listOfficialFxSources,
} from "./index";

describe("pack catalog", () => {
  it("lists each jurisdiction's local product names with their core types", () => {
    expect(listInstrumentAliases("py")).toContainEqual(
      expect.objectContaining({ id: "cda", instrumentType: "time_deposit" }),
    );
    expect(listInstrumentAliases("us")).toContainEqual(
      expect.objectContaining({ id: "certificate_of_deposit", instrumentType: "time_deposit" }),
    );
    expect(listInstrumentAliases("zz")).toEqual([]);
  });

  it("carries fixed-rate term defaults for local products, without sources (ADR-0021)", () => {
    const cda = listInstrumentAliases("py").find(({ id }) => id === "cda");
    expect(cda?.termDefaults).toEqual({
      couponFrequency: "monthly",
      dayCount: "act_365_fixed",
      compounding: "simple",
      businessDayConvention: "following",
      calendar: "py_national",
      earlyRedemption: { type: "not_allowed" },
    });
    expect(listInstrumentAliases("py").find(({ id }) => id === "caja_de_ahorro")?.termDefaults).toBeNull();
  });

  it("lists official FX sources of enabled packs and labels their providers (ADR-0022)", () => {
    expect(listOfficialFxSources(["py", "us", "zz"])).toEqual([
      {
        jurisdictionCode: "py",
        quoteCurrency: "PYG",
        provider: "frankfurter",
        providerId: "frankfurter_bcp",
        upstream: "BCP",
        baseCurrencies: ["USD", "EUR", "BRL", "ARS"],
      },
    ]);
    expect(getProviderLabel({ providerId: "frankfurter_bcp", language: "es" })).toBe("BCP vía Frankfurter");
    expect(getProviderLabel({ providerId: "frankfurter_bcp", language: "en" })).toBe("BCP via Frankfurter");
    // Falls back to the pack's default language.
    expect(getProviderLabel({ providerId: "frankfurter_bcp", language: "pt" })).toBe("BCP vía Frankfurter");
    expect(getProviderLabel({ providerId: "unknown", language: "es" })).toBeUndefined();
  });

  it("labels products in the requested language, falling back to the pack's default", () => {
    expect(
      getInstrumentAliasLabel({ jurisdictionCode: "py", aliasKey: "caja_de_ahorro", language: "es" }),
    ).toBe("Caja de ahorro");
    expect(
      getInstrumentAliasLabel({ jurisdictionCode: "py", aliasKey: "caja_de_ahorro", language: "en" }),
    ).toBe("Caja de ahorro (savings account)");
    // A language the pack doesn't have falls back to the pack's default (Spanish).
    expect(
      getInstrumentAliasLabel({ jurisdictionCode: "py", aliasKey: "caja_de_ahorro", language: "pt" }),
    ).toBe("Caja de ahorro");
    expect(
      getInstrumentAliasLabel({ jurisdictionCode: "py", aliasKey: "unknown", language: "es" }),
    ).toBeUndefined();
  });
});
