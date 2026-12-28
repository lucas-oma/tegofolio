// SPDX-License-Identifier: AGPL-3.0-only
/**
 * `@tego/jurisdictions-loader/catalog`: pack data for the running app, with no filesystem access.
 * Regenerate with `pnpm packs:compile` after changing a pack.
 */
import { createMoney, Decimal, parseCurrencyCode, type ContributionLimit } from "@tego/core";

import { type PackCatalogEntry } from "./pack-catalog-types";
import { PACK_CATALOG } from "./pack-catalog.generated";

export { PACK_CATALOG, type PackCatalogEntry };

/** The catalog entry for a jurisdiction, if its pack is compiled in. */
export function findPackCatalogEntry(jurisdictionCode: string): PackCatalogEntry | undefined {
  return PACK_CATALOG.find((entry) => entry.code === jurisdictionCode);
}

/**
 * Local product names offered for a jurisdiction (e.g. CDA, caja de ahorro), with their core types and,
 * for fixed-rate products, their usual terms.
 */
export function listInstrumentAliases(jurisdictionCode: string): PackCatalogEntry["instrumentAliases"] {
  return findPackCatalogEntry(jurisdictionCode)?.instrumentAliases ?? [];
}

/**
 * The local label of a product in `language`, falling back to the pack's default language. Returns
 * `undefined` when the pack has no label, so the caller can show the generic core-type name instead.
 */
export function getInstrumentAliasLabel(options: {
  readonly jurisdictionCode: string;
  readonly aliasKey: string;
  readonly language: string;
}): string | undefined {
  const entry = findPackCatalogEntry(options.jurisdictionCode);
  if (entry === undefined) return undefined;
  const defaultLanguage = entry.defaultLocale.split("-")[0] ?? entry.defaultLocale;
  return (
    entry.messagesByLanguage[options.language]?.instrumentAliases[options.aliasKey] ??
    entry.messagesByLanguage[defaultLanguage]?.instrumentAliases[options.aliasKey]
  );
}

/** Official rate sources of the enabled packs: what the `fx` job fetches, per pack currency (ADR-0022). */
export function listOfficialFxSources(jurisdictionCodes: readonly string[]): {
  readonly jurisdictionCode: string;
  readonly quoteCurrency: string;
  readonly provider: "frankfurter";
  readonly providerId: string;
  readonly upstream: string;
  readonly baseCurrencies: readonly string[];
}[] {
  return jurisdictionCodes.flatMap((code) => {
    const entry = findPackCatalogEntry(code);
    return entry?.officialFx === null || entry === undefined
      ? []
      : [{ jurisdictionCode: code, quoteCurrency: entry.currency, ...entry.officialFx }];
  });
}

/** A provider's display name (e.g. "BCP vía Frankfurter"), from whichever pack declares it. */
export function getProviderLabel(options: {
  readonly providerId: string;
  readonly language: string;
}): string | undefined {
  for (const entry of PACK_CATALOG) {
    const defaultLanguage = entry.defaultLocale.split("-")[0] ?? entry.defaultLocale;
    const label =
      entry.messagesByLanguage[options.language]?.providers[options.providerId] ??
      entry.messagesByLanguage[defaultLanguage]?.providers[options.providerId];
    if (label !== undefined) return label;
  }
  return undefined;
}

/** Pack messages of a jurisdiction in `language`, then in the pack's default language. */
function listPackMessages(jurisdictionCode: string, language: string) {
  const entry = findPackCatalogEntry(jurisdictionCode);
  if (entry === undefined) return [];
  const defaultLanguage = entry.defaultLocale.split("-")[0] ?? entry.defaultLocale;
  return [entry.messagesByLanguage[language], entry.messagesByLanguage[defaultLanguage]].flatMap(
    (messages) => (messages === undefined ? [] : [messages]),
  );
}

/** A scheme's display names, e.g. its full name and the acronym people know it by. */
export function getSchemeLabel(options: {
  readonly jurisdictionCode: string;
  readonly schemeId: string;
  readonly language: string;
}): { readonly name: string; readonly shortName: string } | undefined {
  return listPackMessages(options.jurisdictionCode, options.language)
    .map(({ schemes }) => schemes[options.schemeId])
    .find((label) => label !== undefined);
}

/** The display name of one of a jurisdiction's ownership categories. */
export function getOwnershipCategoryLabel(options: {
  readonly jurisdictionCode: string;
  readonly categoryId: string;
  readonly language: string;
}): string | undefined {
  return listPackMessages(options.jurisdictionCode, options.language)
    .map(({ ownershipCategories }) => ownershipCategories[options.categoryId])
    .find((label) => label !== undefined);
}

/** The yearly contribution limits of the enabled packs (ADR-0041 §6). */
export function listContributionLimits(jurisdictionCodes: readonly string[]): ContributionLimit[] {
  return jurisdictionCodes.flatMap((code) =>
    (findPackCatalogEntry(code)?.contributionLimits ?? []).map(({ id, planTypes, currency, years }) => {
      const parsed = parseCurrencyCode(currency);
      if (!parsed.ok) throw new Error(`Unknown currency in the catalog: ${currency}`);
      return {
        id,
        planTypes,
        years: years.map(({ year, amount, ageExtras, source }) => ({
          year,
          amount: createMoney(amount, parsed.value),
          ageExtras: ageExtras.map((extra) => ({ ...extra, amount: new Decimal(extra.amount) })),
          source,
        })),
      };
    }),
  );
}

/** The display name of a plan type or a contribution limit. Their ids are unique across packs. */
export function getContributionLabel(options: {
  readonly kind: "planTypes" | "contributionLimits";
  readonly id: string;
  readonly language: string;
}): string | undefined {
  return PACK_CATALOG.flatMap(({ code }) => listPackMessages(code, options.language))
    .map((messages) => messages[options.kind][options.id])
    .find((label) => label !== undefined);
}
