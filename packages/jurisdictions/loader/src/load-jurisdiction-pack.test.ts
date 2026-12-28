// SPDX-License-Identifier: AGPL-3.0-only
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import {
  calculateContributionRoom,
  Decimal,
  parseIsoDate,
  type CapRule,
  type IsoDate,
  type ParameterSeries,
} from "@tego/core";
import { afterEach, describe, expect, it } from "vitest";

import { loadJurisdictionPack } from "./load-jurisdiction-pack";
import { loadJurisdictionRegistry } from "./load-jurisdiction-registry";
import { parseYamlPackText } from "./read-pack-file";
import { renderVerificationReport } from "./render-verification-report";

function isoDate(value: string): IsoDate {
  const parsed = parseIsoDate(value);
  if (!parsed.ok) throw new Error(value);
  return parsed.value;
}

/** Test-only cap resolution (the real evaluator arrives with the coverage engine). */
function resolveCap(cap: CapRule, series: readonly ParameterSeries[], onDate: IsoDate): Decimal {
  if (cap.type === "fixed") return cap.amount.amount;
  if (cap.type === "unlimited") throw new Error("unlimited cap has no amount");
  const value = series
    .find(({ id }) => id === cap.parameterSeriesId)
    ?.values.find(
      (entry) =>
        entry.effectiveFrom <= onDate && (entry.effectiveTo === undefined || onDate <= entry.effectiveTo),
    );
  if (value === undefined) throw new Error("no value");
  return value.amount.amount.times(cap.multiplier);
}

describe("committed packs", () => {
  it("are all valid", async () => {
    const loaded = await loadJurisdictionRegistry({});
    if (!loaded.ok) throw new Error(JSON.stringify(loaded.error, null, 2));
    expect(loaded.value.map((pack) => pack.manifest.code)).toEqual(["py", "us"]);
  });

  it.each([
    // [limit, year, birth year, expected]: Notices 2025-67 and 2026-66.
    ["ira_limit_us", 2026, 1990, "7500"],
    ["ira_limit_us", 2026, 1976, "8600"],
    ["ira_limit_us", 2027, 1977, "8600"],
    ["elective_deferral_limit_us", 2026, 1990, "24500"],
    ["elective_deferral_limit_us", 2026, 1976, "32500"],
    ["elective_deferral_limit_us", 2026, 1966, "35750"],
    ["elective_deferral_limit_us", 2027, 1990, "25500"],
    ["elective_deferral_limit_us", 2027, 1977, "34000"],
    ["elective_deferral_limit_us", 2027, 1964, "37250"],
    ["elective_deferral_limit_us", 2027, 1963, "34000"],
  ])("US %s for %i, born in %i, is %s (golden)", async (id, year, birthYear, expected) => {
    const loaded = await loadJurisdictionRegistry({ codes: ["us"] });
    if (!loaded.ok) throw new Error(JSON.stringify(loaded.error));
    const limit = loaded.value[0]?.contributionLimits.find((entry) => entry.id === id);
    if (limit === undefined) throw new Error("missing limit");
    expect(calculateContributionRoom({ limit, year, birthYear, contributions: [] })?.limit.toString()).toBe(
      expected,
    );
  });

  it("PY-FGD caps match the published amounts (golden)", async () => {
    const loaded = await loadJurisdictionRegistry({ codes: ["py"] });
    if (!loaded.ok) throw new Error(JSON.stringify(loaded.error));
    const [pack] = loaded.value;
    const scheme = pack?.schemes.find(({ id }) => id === "PY-FGD");
    if (pack === undefined || scheme === undefined) throw new Error("missing PY-FGD");

    const [previous, current] = scheme.versions;
    if (previous === undefined || current === undefined) throw new Error("expected two versions");
    expect(
      resolveCap(previous.cap, pack.parameterSeries, isoDate("2026-06-30")).equals(new Decimal("217428600")),
    ).toBe(true);
    expect(
      resolveCap(current.cap, pack.parameterSeries, isoDate("2026-07-01")).equals(new Decimal("228300000")),
    ).toBe(true);

    expect(current.debtNetting).toBe("all");
    // Per the FGD director (ueno bank, Nov 2026): capital plus interest accrued to the resolution date,
    // paid in guaraníes at the BCP rate of that date.
    expect(current.coveredBase).toBe("principal_plus_accrued");
    expect(current.payoutCurrency).toBe("scheme_currency");
    expect(current.capFxConversion).toEqual({ rateSource: "bcp_reference_rate", at: "resolution_date" });
    expect(current.jointAccounts.method).toBe("equal_shares");
    expect(current.payoutOrdering).toBe("linear_increment");
    expect(current.excludedInstrumentTypes).toContain("bank_subordinated_bond");
    expect(current.excludedInstrumentTypes).toContain("cooperative_deposit");
  });

  it("keeps the BNF outside the FGD, under an unlimited State guarantee (ADR-0017)", async () => {
    const loaded = await loadJurisdictionRegistry({ codes: ["py"] });
    if (!loaded.ok) throw new Error(JSON.stringify(loaded.error));
    const schemes = loaded.value[0]?.schemes ?? [];
    const fgd = schemes.find(({ id }) => id === "PY-FGD");
    const bnf = schemes.find(({ id }) => id === "PY-BNF");
    for (const version of fgd?.versions ?? []) {
      expect(version.memberOverrides).toEqual([]);
      expect(version.memberInstitutionTypes).not.toContain("state_owned_bank");
    }
    expect(bnf?.versions[0]?.cap).toEqual({ type: "unlimited" });
    expect(bnf?.versions[0]?.memberOverrides).toEqual([
      { institutionId: "banco_nacional_de_fomento", isMember: true },
    ]);
  });

  it("lists the brief's open PY verification items", async () => {
    const loaded = await loadJurisdictionRegistry({ codes: ["py"] });
    if (!loaded.ok) throw new Error(JSON.stringify(loaded.error));
    const questions = loaded.value
      .flatMap((pack) => pack.verificationItems.map(({ question }) => question))
      .join("\n");
    expect(questions).toMatch(/start date/);
    expect(questions).toMatch(/official BCP or FGD publication/);
    expect(questions).toMatch(/BNF/);
    expect(questions).toMatch(/BNF/);
  });
});

describe("invalid packs", () => {
  let directory: string | undefined;

  afterEach(async () => {
    if (directory !== undefined) await rm(directory, { recursive: true, force: true });
    directory = undefined;
  });

  async function writePack(files: Record<string, string>): Promise<string> {
    directory = await mkdtemp(path.join(tmpdir(), "tego-pack-"));
    for (const [relativePath, content] of Object.entries(files)) {
      const absolutePath = path.join(directory, "zz", relativePath);
      await mkdir(path.dirname(absolutePath), { recursive: true });
      await writeFile(absolutePath, content);
    }
    return directory;
  }

  const validBase = {
    "pack.yaml":
      "code: zz\ncurrency: USD\ndefault_locale: en\nversion: 0.1.0\nstatus: draft\nmaintainers: []\n",
    "institutions.yaml":
      "source:\n  url: https://example.org\ninstitutions:\n  - id: bank_a\n    name: Bank A\n    type: bank\n",
    "instrument-aliases.yaml": "aliases:\n  - id: deposit\n    instrument_type: time_deposit\n",
    "i18n/en.json":
      '{ "instrumentAliases": { "deposit": "Deposit" }, "schemes": { "ZZ-DIS": { "name": "Scheme", "shortName": "DIS" } } }',
  };

  const versionYaml = (overrides: { cap?: string; extra?: string; effective?: string } = {}): string => `
  - effective_from: "${overrides.effective ?? "2026-01-01"}"
    cap: ${overrides.cap ?? '{ type: fixed, amount: "1000", currency: USD }'}
    scope: per_person_per_institution
    aggregation: sum_all_eligible
    debt_netting: none
    covered_base: principal_only
    joint_accounts: { method: equal_shares }
    covered_instrument_types: [time_deposit]
    excluded_instrument_types: []
    excluded_parties: []
    full_coverage_exceptions: []
    payout_currency: deposit_currency
    resolution_mechanisms: [cash_payout]
    member_institution_types: [bank]
    member_overrides: []${overrides.extra ?? ""}
    sources:
      cap: { url: "https://example.org" }
      scope: { url: "https://example.org" }
      aggregation: { url: "https://example.org" }
      debt_netting: { url: "https://example.org" }
      covered_base: { url: "https://example.org" }
      joint_accounts: { url: "https://example.org" }
      covered_instrument_types: { url: "https://example.org" }
      excluded_instrument_types: { url: "https://example.org" }
      excluded_parties: { url: "https://example.org" }
      full_coverage_exceptions: { url: "https://example.org" }
      payout_currency: { url: "https://example.org" }
      resolution_mechanisms: { url: "https://example.org" }
      member_institution_types: { url: "https://example.org" }
      member_overrides: { url: "https://example.org" }`;

  const schemeYaml = (versions: string): string =>
    `id: ZZ-DIS\njurisdiction: zz\nname: Scheme\nlaw: Law\nadministrator: Admin\nsource: { url: "https://example.org" }\nversions:${versions}\noverrides: []\n`;

  async function issuesFor(files: Record<string, string>): Promise<string[]> {
    const packsDirectory = await writePack({ ...validBase, ...files });
    const loaded = await loadJurisdictionPack({ packsDirectory, code: "zz" });
    return loaded.ok ? [] : loaded.error.map((issue) => `${issue.file} › ${issue.path}: ${issue.message}`);
  }

  it("accepts the minimal valid fixture", async () => {
    expect(await issuesFor({ "schemes/ZZ-DIS.yaml": schemeYaml(versionYaml()) })).toEqual([]);
  });

  it("rejects a rule without a source", async () => {
    const issues = await issuesFor({
      "schemes/ZZ-DIS.yaml": schemeYaml(versionYaml({ extra: "\n    payout_deadline_days: 15" })),
    });
    expect(issues.join("\n")).toMatch(/payoutDeadlineDays.*has no source/);
  });

  it("accepts co-insurance and requires a source for it", async () => {
    const coinsurance = '\n    coinsurance: { ratio: "0.9", applies_to: eligible_balance }';
    const sourced = versionYaml({ extra: coinsurance }).replace(
      "    sources:\n",
      '    sources:\n      coinsurance: { url: "https://example.org" }\n',
    );
    expect(await issuesFor({ "schemes/ZZ-DIS.yaml": schemeYaml(sourced) })).toEqual([]);
    const unsourced = await issuesFor({
      "schemes/ZZ-DIS.yaml": schemeYaml(versionYaml({ extra: coinsurance })),
    });
    expect(unsourced.join("\n")).toMatch(/coinsurance.*has no source/);
  });

  it("rejects a co-insurance ratio outside (0, 1]", async () => {
    const extra = '\n    coinsurance: { ratio: "1.5", applies_to: capped_amount }';
    const issues = await issuesFor({ "schemes/ZZ-DIS.yaml": schemeYaml(versionYaml({ extra })) });
    expect(issues.join("\n")).toMatch(/coinsurance\.ratio.*fraction/);
  });

  it("accepts an unlimited cap and rejects one with an amount", async () => {
    expect(
      await issuesFor({ "schemes/ZZ-DIS.yaml": schemeYaml(versionYaml({ cap: "{ type: unlimited }" })) }),
    ).toEqual([]);
    const issues = await issuesFor({
      "schemes/ZZ-DIS.yaml": schemeYaml(
        versionYaml({ cap: '{ type: unlimited, amount: "1", currency: USD }' }),
      ),
    });
    expect(issues.join("\n")).toMatch(/versions\.0\.cap/);
  });

  it("rejects overlapping versions", async () => {
    const issues = await issuesFor({
      "schemes/ZZ-DIS.yaml": schemeYaml(versionYaml() + versionYaml({ effective: "2026-06-01" })),
    });
    expect(issues.join("\n")).toMatch(/must not overlap/);
  });

  it("rejects decimals written as YAML numbers", async () => {
    const issues = await issuesFor({
      "schemes/ZZ-DIS.yaml": schemeYaml(
        versionYaml({ cap: "{ type: fixed, amount: 1000.5, currency: USD }" }),
      ),
    });
    expect(issues.join("\n")).toMatch(/versions\.0\.cap\.amount/);
  });

  it("rejects references to unknown parameter series and institutions", async () => {
    const issues = await issuesFor({
      "schemes/ZZ-DIS.yaml": schemeYaml(
        versionYaml({
          cap: '{ type: parameter_multiple, multiplier: "10", parameter_series_id: missing_series, currency: USD }',
        }).replace(
          "member_overrides: []",
          "member_overrides: [{ institution_id: unknown_bank, is_member: true }]",
        ),
      ),
    });
    expect(issues.join("\n")).toMatch(/Unknown parameter series "missing_series"/);
    expect(issues.join("\n")).toMatch(/Unknown institution "unknown_bank"/);
  });

  it("rejects non-core instrument types and local-language enum values", async () => {
    const issues = await issuesFor({
      "instrument-aliases.yaml": "aliases:\n  - id: cda\n    instrument_type: cda\n",
    });
    expect(issues.join("\n")).toMatch(/instrument-aliases\.yaml › aliases\.0\.instrumentType/);
  });

  it("checks product term defaults: known calendar, fixed-rate products only (ADR-0021)", async () => {
    const defaults = (calendar: string) =>
      `    term_defaults:\n      coupon_frequency: monthly\n      day_count: act_365_fixed\n      compounding: simple\n      business_day_convention: following\n      calendar: ${calendar}\n      early_redemption: { type: not_allowed }\n      source: { url: "https://example.org" }\n`;
    const calendar =
      'id: zz_national\ndescription: Holidays\nsource: { url: "https://example.org" }\nholidays: []\n';
    const scheme = {
      "schemes/ZZ-DIS.yaml": schemeYaml(versionYaml()),
      "calendars/zz_national.yaml": calendar,
    };
    expect(
      await issuesFor({
        ...scheme,
        "instrument-aliases.yaml": `aliases:\n  - id: deposit\n    instrument_type: time_deposit\n${defaults("zz_national")}`,
      }),
    ).toEqual([]);
    const issues = await issuesFor({
      ...scheme,
      "instrument-aliases.yaml": `aliases:\n  - id: deposit\n    instrument_type: savings_account\n${defaults("nope")}`,
    });
    expect(issues).toEqual([
      "zz/instrument-aliases.yaml › aliases.0.termDefaults.calendar: Unknown calendar in this pack",
      "zz/instrument-aliases.yaml › aliases.0.termDefaults: Term defaults are only for fixed-rate products",
    ]);
  });

  it("rejects missing translations for the default language", async () => {
    const issues = await issuesFor({
      "schemes/ZZ-DIS.yaml": schemeYaml(versionYaml()),
      "i18n/en.json":
        '{ "instrumentAliases": {}, "schemes": { "ZZ-DIS": { "name": "S", "shortName": "S" } } }',
    });
    expect(issues.join("\n")).toMatch(/instrumentAliases\.deposit: Missing label/);
  });

  it("rejects a file whose name doesn't match its id", async () => {
    const issues = await issuesFor({ "schemes/ZZ-OTHER.yaml": schemeYaml(versionYaml()) });
    expect(issues.join("\n")).toMatch(/File name must match the id/);
  });
});

describe("parseYamlPackText", () => {
  it("camelizes keys but not values, and keeps dates as strings", () => {
    expect(
      parseYamlPackText('effective_from: "2026-07-01"\ncovered_base: principal_only\nas_of: 2026-07-01\n'),
    ).toEqual({
      ok: true,
      value: { effectiveFrom: "2026-07-01", coveredBase: "principal_only", asOf: "2026-07-01" },
    });
  });

  it("rejects aliases so versions can't share blocks", () => {
    const parsed = parseYamlPackText("a: &rules { x: 1 }\nb: *rules\n");
    expect(parsed.ok).toBe(false);
  });

  it("rejects duplicate keys", () => {
    expect(parseYamlPackText("a: 1\na: 2\n").ok).toBe(false);
  });
});

describe("renderVerificationReport", () => {
  it("is sorted, grouped and escapes table cells", () => {
    const report = renderVerificationReport([
      { jurisdiction: "us", file: "us/a.yaml", path: "x", question: "Q | 1" },
      { jurisdiction: "py", file: "py/b.yaml", path: "", question: "Q2" },
    ]);
    expect(report.indexOf("## `py`")).toBeLessThan(report.indexOf("## `us`"));
    expect(report).toContain("Q \\| 1");
    expect(report).toContain("`(file)`");
    expect(renderVerificationReport([])).toContain("No open items.");
  });
});
