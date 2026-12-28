// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from "vitest";

import { loadJurisdictionRegistry } from "../load-jurisdiction-registry";
import {
  getContributionLabel,
  listContributionLimits,
  getInstrumentAliasLabel,
  getOwnershipCategoryLabel,
  getProviderLabel,
  getSchemeLabel,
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

describe("scheme and ownership category labels", () => {
  it("uses the language, falls back to the pack's own, and never invents a name", () => {
    expect(getSchemeLabel({ jurisdictionCode: "py", schemeId: "PY-FGD", language: "es" })?.shortName).toBe(
      "FGD",
    );
    const category = { jurisdictionCode: "us", categoryId: "joint_accounts" };
    expect(getOwnershipCategoryLabel({ ...category, language: "es" })).toBe("Joint accounts");
    expect(getOwnershipCategoryLabel({ ...category, categoryId: "unknown", language: "en" })).toBeUndefined();
    expect(getSchemeLabel({ jurisdictionCode: "zz", schemeId: "ZZ-A", language: "en" })).toBeUndefined();
  });

  it("names every ownership category the packs' schemes use", async () => {
    const packs = await loadJurisdictionRegistry({});
    if (!packs.ok) throw new Error(JSON.stringify(packs.error));
    for (const { manifest, schemes } of packs.value) {
      const categories = schemes.flatMap(({ versions }) =>
        versions.flatMap(({ ownershipCategories }) => ownershipCategories ?? []),
      );
      for (const { id } of categories) {
        expect(
          getOwnershipCategoryLabel({ jurisdictionCode: manifest.code, categoryId: id, language: "en" }),
        ).toBeDefined();
      }
    }
  });
});

describe("contribution limits", () => {
  it("are the enabled packs', with their names in any language", () => {
    expect(listContributionLimits(["py"])).toEqual([]);
    const limits = listContributionLimits(["py", "us"]);
    expect(limits.map(({ id }) => id)).toEqual(["ira_limit_us", "elective_deferral_limit_us"]);
    expect(limits[0]?.years[0]?.amount.amount.toString()).toBe("7500");
    for (const { id, planTypes } of limits) {
      expect(getContributionLabel({ kind: "contributionLimits", id, language: "es" })).toBeDefined();
      for (const planType of planTypes) {
        expect(getContributionLabel({ kind: "planTypes", id: planType, language: "es" })).toBeDefined();
      }
    }
  });
});
