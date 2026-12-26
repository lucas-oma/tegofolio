// SPDX-License-Identifier: AGPL-3.0-only
import { type CurrencyCode, type InsuranceScheme, type ParameterSeries } from "@tego/core";

import { currencyCodeSchema } from "./common";
import { insuranceSchemeSchema } from "./insurance-scheme-schema";
import { parameterSeriesSchema } from "./pack-files-schema";

/** A scheme with what's needed to evaluate it and to trace the rules applied. */
export type StoredInsuranceScheme = {
  readonly scheme: InsuranceScheme;
  /** Its jurisdiction's currency: the one to report in when the scheme has no cap. */
  readonly currency: CurrencyCode;
  /** Fingerprint of each version's rules, by `effectiveFrom`. */
  readonly rulesHashByEffectiveFrom: ReadonlyMap<string, string>;
};

export type InsuranceRules = {
  readonly schemes: readonly StoredInsuranceScheme[];
  readonly parameterSeries: readonly ParameterSeries[];
};

/** The same rules as plain JSON in the packs' form, so they can travel to a browser (ADR-0034). */
export type InsuranceRulesData = {
  readonly schemes: readonly {
    readonly scheme: unknown;
    readonly currency: string;
    readonly rulesHashes: readonly (readonly [effectiveFrom: string, hash: string])[];
  }[];
  readonly parameterSeries: readonly unknown[];
};

/** Checks plain rules with the packs' own schema. Data that doesn't match throws. */
export function parseInsuranceRules(data: InsuranceRulesData): InsuranceRules {
  return {
    schemes: data.schemes.map(({ scheme, currency, rulesHashes }) => ({
      scheme: insuranceSchemeSchema.parse(scheme),
      currency: currencyCodeSchema.parse(currency),
      rulesHashByEffectiveFrom: new Map(rulesHashes),
    })),
    parameterSeries: data.parameterSeries.map((series) => parameterSeriesSchema.parse(series)),
  };
}
