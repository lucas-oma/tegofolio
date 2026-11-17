// SPDX-License-Identifier: AGPL-3.0-only
/**
 * `@tego/jurisdictions-loader/catalog`: pack data for the running app, with no filesystem access.
 * Regenerate with `pnpm packs:compile` after changing a pack.
 */
import { type InstrumentType } from "@tego/core";

import { type PackCatalogEntry } from "./pack-catalog-types";
import { PACK_CATALOG } from "./pack-catalog.generated";

export { PACK_CATALOG, type PackCatalogEntry };

/** The catalog entry for a jurisdiction, if its pack is compiled in. */
export function findPackCatalogEntry(jurisdictionCode: string): PackCatalogEntry | undefined {
  return PACK_CATALOG.find((entry) => entry.code === jurisdictionCode);
}

/** Local product names offered for a jurisdiction (e.g. CDA, caja de ahorro), with their core types. */
export function listInstrumentAliases(
  jurisdictionCode: string,
): readonly { readonly id: string; readonly instrumentType: InstrumentType }[] {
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

/** A pack's business-day calendar by id, if compiled in. */
export function findPackCalendar(
  jurisdictionCode: string,
  calendarId: string,
): PackCatalogEntry["calendars"][number] | undefined {
  return findPackCatalogEntry(jurisdictionCode)?.calendars.find(({ id }) => id === calendarId);
}
