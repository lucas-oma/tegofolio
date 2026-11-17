// SPDX-License-Identifier: AGPL-3.0-only
import { type InstrumentType } from "@tego/core";

/** Runtime data the app needs from one pack (ADR-0006: compiled at build time, no file access). */
export type PackCatalogEntry = {
  readonly code: string;
  readonly currency: string;
  readonly defaultLocale: string;
  /** Local product names, in pack order, mapped to core types. */
  readonly instrumentAliases: readonly { readonly id: string; readonly instrumentType: InstrumentType }[];
  /** Business-day calendars: weekend days (ISO 1–7) and holiday dates (`YYYY-MM-DD`). */
  readonly calendars: readonly {
    readonly id: string;
    readonly weekendDays: readonly number[];
    readonly holidays: readonly string[];
  }[];
  /** Pack labels by language (`es`, `en`…). */
  readonly messagesByLanguage: Readonly<
    Record<
      string,
      {
        readonly instrumentAliases: Readonly<Record<string, string>>;
        readonly schemes: Readonly<Record<string, { readonly name: string; readonly shortName: string }>>;
      }
    >
  >;
};
