// SPDX-License-Identifier: AGPL-3.0-only
import { access, readdir } from "node:fs/promises";
import path from "node:path";

import { isFixedRateInstrumentType } from "@tego/core";
import {
  err,
  ok,
  type CapRule,
  type InsuranceScheme,
  type IsoDate,
  type ParameterSeries,
  type Result,
} from "@tego/core";
import {
  contributionLimitsFileSchema,
  demoHouseholdSchema,
  holidayCalendarSchema,
  instrumentAliasesFileSchema,
  institutionDirectorySchema,
  institutionsFileSchema,
  insuranceSchemeSchema,
  packManifestSchema,
  packMessagesSchema,
  parameterSeriesSchema,
  priceIndexSchema,
  type ContributionLimitsFile,
  type DemoHousehold,
  type HolidayCalendar,
  type InstitutionDirectory,
  type PriceIndex,
  type InstitutionsFile,
  type InstrumentAliasesFile,
  type PackManifest,
  type PackMessages,
} from "@tego/jurisdictions-schema";
import { type z } from "zod";

import { checkDemoHousehold } from "./check-demo-household";
import { collectDocumentReferences, collectVerificationItems } from "./collect-verification-items";
import { type PackIssue, type VerificationItem } from "./pack-issue";
import { readJsonPackFile, readYamlPackFile } from "./read-pack-file";

/** A fully validated jurisdiction pack. */
export type JurisdictionPack = {
  readonly manifest: PackManifest;
  readonly schemes: readonly InsuranceScheme[];
  readonly parameterSeries: readonly ParameterSeries[];
  readonly institutions: InstitutionsFile["institutions"];
  readonly instrumentAliases: InstrumentAliasesFile["aliases"];
  readonly calendars: readonly HolidayCalendar[];
  readonly contributionLimits: ContributionLimitsFile["limits"];
  /** The list to search when adding an institution, if the pack has one (ADR-0035). */
  readonly institutionDirectory: InstitutionDirectory | undefined;
  readonly priceIndex: PriceIndex | undefined;
  /** The example household, if the pack has one (ADR-0032). */
  readonly demo: DemoHousehold | undefined;
  /** Pack labels by language (`es`, `en`…). */
  readonly messagesByLanguage: Readonly<Record<string, PackMessages>>;
  readonly verificationItems: readonly VerificationItem[];
};

/**
 * Loads, validates and cross-checks the pack in `<packsDirectory>/<code>/`. It collects **all** issues
 * instead of stopping at the first one, so a contributor sees every problem in one run.
 */
export async function loadJurisdictionPack(options: {
  readonly packsDirectory: string;
  readonly code: string;
}): Promise<Result<JurisdictionPack, readonly PackIssue[]>> {
  const packDirectory = path.join(options.packsDirectory, options.code);
  const issues: PackIssue[] = [];
  const verificationItems: VerificationItem[] = [];
  const missingDocuments = new Map<string, string>();

  const loadFile = async <Schema extends z.ZodType>(
    relativePath: string,
    schema: Schema,
    format: "yaml" | "json" = "yaml",
  ): Promise<z.output<Schema> | undefined> => {
    const file = `${options.code}/${relativePath}`;
    const absolutePath = path.join(packDirectory, relativePath);
    const raw =
      format === "yaml" ? await readYamlPackFile(absolutePath) : await readJsonPackFile(absolutePath);
    if (!raw.ok) {
      issues.push({ file, path: "", message: raw.error });
      return undefined;
    }
    verificationItems.push(
      ...collectVerificationItems({ jurisdiction: options.code, file, data: raw.value }),
    );
    for (const reference of collectDocumentReferences(raw.value)) {
      if (!(await exists(path.join(packDirectory, reference.document)))) {
        missingDocuments.set(reference.document, file);
      }
    }
    const parsed = schema.safeParse(raw.value);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        issues.push({ file, path: issue.path.map(String).join("."), message: issue.message });
      }
      return undefined;
    }
    return parsed.data;
  };

  const manifest = await loadFile("pack.yaml", packManifestSchema);
  const institutionsFile = await loadFile("institutions.yaml", institutionsFileSchema);
  const aliasesFile = await loadFile("instrument-aliases.yaml", instrumentAliasesFileSchema);
  const contributionLimitsFile = (await exists(path.join(packDirectory, "contribution-limits.yaml")))
    ? await loadFile("contribution-limits.yaml", contributionLimitsFileSchema)
    : { limits: [] };

  const institutionDirectory = (await exists(path.join(packDirectory, "institution-directory.json")))
    ? await loadFile("institution-directory.json", institutionDirectorySchema, "json")
    : undefined;

  const priceIndex = (await exists(path.join(packDirectory, "price-index.json")))
    ? await loadFile("price-index.json", priceIndexSchema, "json")
    : undefined;
  const demo = (await exists(path.join(packDirectory, "demo/household.yaml")))
    ? await loadFile("demo/household.yaml", demoHouseholdSchema)
    : undefined;

  const schemes = await loadDirectory(packDirectory, "schemes", ".yaml", (relativePath) =>
    loadFile(relativePath, insuranceSchemeSchema),
  );
  const parameterSeries = await loadDirectory(packDirectory, "parameters", ".yaml", (relativePath) =>
    loadFile(relativePath, parameterSeriesSchema),
  );
  const calendars = await loadDirectory(packDirectory, "calendars", ".yaml", (relativePath) =>
    loadFile(relativePath, holidayCalendarSchema),
  );
  const messages = await loadDirectory(packDirectory, "i18n", ".json", (relativePath) =>
    loadFile(relativePath, packMessagesSchema, "json"),
  );

  for (const [document, file] of [...missingDocuments.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    verificationItems.push({
      jurisdiction: options.code,
      file,
      path: "document",
      question: `Commit the source text \`${document}\` to the pack.`,
    });
  }

  if (
    manifest === undefined ||
    institutionsFile === undefined ||
    aliasesFile === undefined ||
    contributionLimitsFile === undefined ||
    issues.length > 0
  ) {
    return err(issues);
  }

  const pack: JurisdictionPack = {
    manifest,
    schemes: schemes.map(({ value }) => value),
    parameterSeries: parameterSeries.map(({ value }) => value),
    institutions: institutionsFile.institutions,
    instrumentAliases: aliasesFile.aliases,
    calendars: calendars.map(({ value }) => value),
    contributionLimits: contributionLimitsFile.limits,
    institutionDirectory,
    priceIndex,
    demo,
    messagesByLanguage: Object.fromEntries(messages.map(({ name, value }) => [name, value])),
    verificationItems,
  };

  issues.push(
    ...checkFileNames({ code: options.code, schemes, parameterSeries, calendars }),
    ...checkCrossReferences({ code: options.code, pack }),
    ...(demo === undefined ? [] : checkDemoHousehold(demo, pack)).map((issue) => ({
      ...issue,
      file: `${options.code}/demo/household.yaml`,
    })),
  );
  return issues.length > 0 ? err(issues) : ok(pack);
}

type NamedValue<T> = { readonly name: string; readonly relativePath: string; readonly value: T };

async function loadDirectory<T>(
  packDirectory: string,
  directory: string,
  extension: string,
  load: (relativePath: string) => Promise<T | undefined>,
): Promise<NamedValue<T>[]> {
  let entries: string[];
  try {
    entries = await readdir(path.join(packDirectory, directory));
  } catch {
    return [];
  }
  const results: NamedValue<T>[] = [];
  for (const entry of entries.filter((name) => name.endsWith(extension)).sort()) {
    const relativePath = `${directory}/${entry}`;
    const value = await load(relativePath);
    if (value !== undefined) {
      results.push({ name: entry.slice(0, -extension.length), relativePath, value });
    }
  }
  return results;
}

async function exists(absolutePath: string): Promise<boolean> {
  try {
    await access(absolutePath);
    return true;
  } catch {
    return false;
  }
}

function checkFileNames(options: {
  readonly code: string;
  readonly schemes: readonly NamedValue<InsuranceScheme>[];
  readonly parameterSeries: readonly NamedValue<ParameterSeries>[];
  readonly calendars: readonly NamedValue<HolidayCalendar>[];
}): PackIssue[] {
  const issues: PackIssue[] = [];
  for (const entries of [options.schemes, options.parameterSeries, options.calendars]) {
    for (const { name, relativePath, value } of entries) {
      if (value.id !== name) {
        issues.push({
          file: `${options.code}/${relativePath}`,
          path: "id",
          message: `File name must match the id ("${value.id}")`,
        });
      }
    }
  }
  return issues;
}

function findDuplicates(values: readonly string[]): string[] {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const value of values) {
    if (seen.has(value)) duplicates.add(value);
    seen.add(value);
  }
  return [...duplicates];
}

/** Whether `series` has a value in force on `date`. */
function hasValueOn(series: ParameterSeries, date: IsoDate): boolean {
  return series.values.some(
    (value) => value.effectiveFrom <= date && (value.effectiveTo === undefined || date <= value.effectiveTo),
  );
}

function checkCrossReferences(options: {
  readonly code: string;
  readonly pack: JurisdictionPack;
}): PackIssue[] {
  const { code, pack } = options;
  const issues: PackIssue[] = [];
  const add = (file: string, issuePath: string, message: string): void => {
    issues.push({ file: `${code}/${file}`, path: issuePath, message });
  };

  if (pack.manifest.code !== code) {
    add("pack.yaml", "code", `Pack code "${pack.manifest.code}" doesn't match its folder "${code}"`);
  }

  for (const [label, ids, file] of [
    ["institution", pack.institutions.map(({ id }) => id), "institutions.yaml"],
    ["instrument alias", pack.instrumentAliases.map(({ id }) => id), "instrument-aliases.yaml"],
    ["scheme", pack.schemes.map(({ id }) => id), "schemes"],
    ["parameter series", pack.parameterSeries.map(({ id }) => id), "parameters"],
    ["contribution limit", pack.contributionLimits.map(({ id }) => id), "contribution-limits.yaml"],
    ["plan type", pack.contributionLimits.flatMap(({ planTypes }) => planTypes), "contribution-limits.yaml"],
  ] as const) {
    for (const duplicate of findDuplicates(ids)) {
      add(file, "", `Duplicate ${label} id "${duplicate}"`);
    }
  }

  const seriesById = new Map(pack.parameterSeries.map((series) => [series.id, series]));
  const institutionIds = new Set(pack.institutions.map(({ id }) => id));

  // An account only stores its plan type, so the id has to say the country.
  for (const id of pack.contributionLimits.flatMap(({ id: limitId, planTypes }) => [limitId, ...planTypes])) {
    if (!id.endsWith(`_${code}`)) {
      add("contribution-limits.yaml", "", `Ids in this pack end with "_${code}": "${id}"`);
    }
  }

  for (const series of pack.parameterSeries) {
    if (series.jurisdiction !== code) {
      add(`parameters/${series.id}.yaml`, "jurisdiction", `Expected jurisdiction "${code}"`);
    }
  }

  for (const scheme of pack.schemes) {
    const file = `schemes/${scheme.id}.yaml`;
    if (scheme.jurisdiction !== code) {
      add(file, "jurisdiction", `Expected jurisdiction "${code}"`);
    }
    if (!scheme.id.startsWith(`${code.toUpperCase()}-`)) {
      add(file, "id", `Scheme ids in this pack start with "${code.toUpperCase()}-"`);
    }

    const checkCap = (cap: CapRule | undefined, onDate: IsoDate, capPath: string): void => {
      if (cap?.type !== "parameter_multiple") return;
      const series = seriesById.get(cap.parameterSeriesId);
      if (series === undefined) {
        add(file, capPath, `Unknown parameter series "${cap.parameterSeriesId}"`);
        return;
      }
      if (series.currency !== cap.currency) {
        add(file, capPath, `Cap currency ${cap.currency} differs from series currency ${series.currency}`);
      }
      if (!hasValueOn(series, onDate)) {
        add(file, capPath, `Series "${series.id}" has no value in force on ${onDate}`);
      }
    };

    scheme.versions.forEach((version, index) => {
      const base = `versions.${index}`;
      checkCap(version.cap, version.effectiveFrom, `${base}.cap`);
      version.ownershipCategories?.forEach((category, categoryIndex) => {
        checkCap(category.cap, version.effectiveFrom, `${base}.ownershipCategories.${categoryIndex}.cap`);
      });
      version.subCaps?.forEach((subCap, subCapIndex) => {
        checkCap(subCap.cap, version.effectiveFrom, `${base}.subCaps.${subCapIndex}.cap`);
      });
      version.globalLimits?.forEach((limit, limitIndex) => {
        checkCap(limit.cap, version.effectiveFrom, `${base}.globalLimits.${limitIndex}.cap`);
      });
      version.memberOverrides.forEach((override, overrideIndex) => {
        if (!institutionIds.has(override.institutionId)) {
          add(
            file,
            `${base}.memberOverrides.${overrideIndex}`,
            `Unknown institution "${override.institutionId}"`,
          );
        }
      });
    });
    scheme.overrides.forEach((override, index) => {
      checkCap(override.cap, override.effectiveFrom, `overrides.${index}.cap`);
    });
  }

  const defaultLanguage = pack.manifest.defaultLocale.split("-")[0] ?? pack.manifest.defaultLocale;
  if (!Object.hasOwn(pack.messagesByLanguage, defaultLanguage)) {
    add(`i18n/${defaultLanguage}.json`, "", "Missing messages for the pack's default language");
  }
  const officialFx = pack.manifest.officialFx;
  if (officialFx?.baseCurrencies.includes(pack.manifest.currency) === true) {
    add("pack.yaml", "officialFx.baseCurrencies", "The pack's own currency can't be a base currency");
  }
  const calendarIds = new Set(pack.calendars.map(({ id }) => id));
  pack.instrumentAliases.forEach((alias, index) => {
    if (alias.termDefaults === undefined) return;
    if (!calendarIds.has(alias.termDefaults.calendar)) {
      add(
        "instrument-aliases.yaml",
        `aliases.${index}.termDefaults.calendar`,
        "Unknown calendar in this pack",
      );
    }
    if (!isFixedRateInstrumentType(alias.instrumentType)) {
      add(
        "instrument-aliases.yaml",
        `aliases.${index}.termDefaults`,
        "Term defaults are only for fixed-rate products",
      );
    }
  });
  const aliasIds = new Set(pack.instrumentAliases.map(({ id }) => id));
  const schemeIds = new Set(pack.schemes.map(({ id }) => id));
  const defaultMessages = pack.messagesByLanguage[defaultLanguage];
  for (const { id, planTypes } of pack.contributionLimits) {
    const file = `i18n/${defaultLanguage}.json`;
    if (!Object.hasOwn(defaultMessages?.contributionLimits ?? {}, id)) {
      add(file, `contributionLimits.${id}`, "Missing label");
    }
    for (const planType of planTypes) {
      if (!Object.hasOwn(defaultMessages?.planTypes ?? {}, planType)) {
        add(file, `planTypes.${planType}`, "Missing label");
      }
    }
  }
  for (const [language, messages] of Object.entries(pack.messagesByLanguage)) {
    const file = `i18n/${language}.json`;
    for (const aliasId of aliasIds) {
      if (!Object.hasOwn(messages.instrumentAliases, aliasId)) {
        add(file, `instrumentAliases.${aliasId}`, "Missing label");
      }
    }
    for (const aliasId of Object.keys(messages.instrumentAliases)) {
      if (!aliasIds.has(aliasId)) add(file, `instrumentAliases.${aliasId}`, "Label for an unknown alias");
    }
    for (const schemeId of schemeIds) {
      if (!Object.hasOwn(messages.schemes, schemeId)) add(file, `schemes.${schemeId}`, "Missing label");
    }
    const providerId = pack.manifest.officialFx?.providerId;
    if (providerId !== undefined && !Object.hasOwn(messages.providers, providerId)) {
      add(file, `providers.${providerId}`, "Missing label");
    }
    for (const schemeId of Object.keys(messages.schemes)) {
      if (!schemeIds.has(schemeId)) add(file, `schemes.${schemeId}`, "Label for an unknown scheme");
    }
  }

  return issues;
}
