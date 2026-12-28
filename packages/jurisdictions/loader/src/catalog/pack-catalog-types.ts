// SPDX-License-Identifier: AGPL-3.0-only
import { type InstrumentType, type SourceReference } from "@tego/core";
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
  /** Official reference rates into the pack currency (ADR-0022), without their source; `null` if none. */
  readonly officialFx: {
    readonly provider: "frankfurter";
    readonly providerId: string;
    readonly upstream: string;
    readonly baseCurrencies: readonly string[];
  } | null;
  /** The most a person can put in each year (ADR-0041 §6). Amounts are decimals written as text. */
  readonly contributionLimits: readonly {
    readonly id: string;
    readonly planTypes: readonly string[];
    readonly currency: string;
    readonly years: readonly {
      readonly year: number;
      readonly amount: string;
      readonly ageExtras: readonly {
        readonly fromAge: number;
        readonly toAge?: number | undefined;
        readonly amount: string;
      }[];
      readonly source: SourceReference;
    }[];
  }[];
  /** Pack labels by language (`es`, `en`…). */
  readonly messagesByLanguage: Readonly<
    Record<
      string,
      {
        readonly instrumentAliases: Readonly<Record<string, string>>;
        readonly schemes: Readonly<Record<string, { readonly name: string; readonly shortName: string }>>;
        readonly providers: Readonly<Record<string, string>>;
        readonly ownershipCategories: Readonly<Record<string, string>>;
        readonly planTypes: Readonly<Record<string, string>>;
        readonly contributionLimits: Readonly<Record<string, string>>;
      }
    >
  >;
};
