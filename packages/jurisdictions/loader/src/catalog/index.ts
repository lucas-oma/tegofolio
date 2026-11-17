// SPDX-License-Identifier: AGPL-3.0-only
/**
 * `@tego/jurisdictions-loader/catalog`: pack data for the running app, with no filesystem access.
 * Regenerate with `pnpm packs:compile` after changing a pack.
 */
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
