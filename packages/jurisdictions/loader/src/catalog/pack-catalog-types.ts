// SPDX-License-Identifier: AGPL-3.0-only
import { type InstrumentType } from "@tego/core";
import { type FixedRateTermDefaults } from "@tego/jurisdictions-schema";

/** Runtime data the app needs from one pack (ADR-0006: compiled at build time, no file access). */
export type PackCatalogEntry = {
  readonly code: string;
  readonly currency: string;
  readonly defaultLocale: string;
  /** Local product names, in pack order, mapped to core types. */
  readonly instrumentAliases: readonly {
    readonly id: string;
    readonly instrumentType: InstrumentType;
    /** The product's usual fixed-rate terms (ADR-0021), without their sources. */
    readonly termDefaults: Omit<FixedRateTermDefaults, "source"> | null;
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
