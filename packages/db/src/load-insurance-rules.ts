// SPDX-License-Identifier: AGPL-3.0-only
import { type CurrencyCode, type InsuranceScheme, type ParameterSeries } from "@tego/core";
import { currencyCodeSchema, insuranceSchemeSchema, parameterSeriesSchema } from "@tego/jurisdictions-schema";
import { asc, eq } from "drizzle-orm";

import { type Database } from "./database";
import {
  insuranceSchemeOverrides,
  insuranceSchemes,
  insuranceSchemeVersions,
  jurisdictions,
  parameterValues,
} from "./schema";

/** A scheme read from the reference tables. */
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

/**
 * Every enabled scheme with its versions and overrides, plus the parameter series behind their caps, in the
 * form the coverage evaluator takes. The stored JSON goes through the packs' own schema, so rows that don't
 * match it fail loudly instead of giving a wrong coverage number. Shared reference data.
 */
export async function loadInsuranceRules(db: Database): Promise<InsuranceRules> {
  const schemeRows = await db
    .select({ scheme: insuranceSchemes, currency: jurisdictions.currency })
    .from(insuranceSchemes)
    .innerJoin(jurisdictions, eq(insuranceSchemes.jurisdictionCode, jurisdictions.code))
    .orderBy(asc(insuranceSchemes.id));
  const versionRows = await db
    .select()
    .from(insuranceSchemeVersions)
    .orderBy(asc(insuranceSchemeVersions.effectiveFrom));
  const overrideRows = await db
    .select()
    .from(insuranceSchemeOverrides)
    .orderBy(asc(insuranceSchemeOverrides.effectiveFrom));
  const valueRows = await db.select().from(parameterValues).orderBy(asc(parameterValues.effectiveFrom));

  const schemes = schemeRows.map(({ scheme, currency }): StoredInsuranceScheme => {
    const versions = versionRows.filter(({ schemeId }) => schemeId === scheme.id);
    return {
      scheme: insuranceSchemeSchema.parse({
        id: scheme.id,
        jurisdiction: scheme.jurisdictionCode,
        name: scheme.name,
        law: scheme.law,
        administrator: scheme.administrator,
        source: scheme.source,
        versions: versions.map(({ rules, effectiveFrom, effectiveTo }) => ({
          ...toPackForm(rules),
          effectiveFrom,
          effectiveTo: effectiveTo ?? undefined,
        })),
        overrides: overrideRows
          .filter(({ schemeId }) => schemeId === scheme.id)
          .map(({ rules, overrideKey, type, effectiveFrom, effectiveTo }) => ({
            ...toPackForm(rules),
            id: overrideKey,
            type,
            effectiveFrom,
            effectiveTo: effectiveTo ?? undefined,
          })),
      }),
      currency: currencyCodeSchema.parse(currency),
      rulesHashByEffectiveFrom: new Map(
        versions.map(({ effectiveFrom, rulesHash }) => [effectiveFrom, rulesHash]),
      ),
    };
  });

  const parameterSeries = [...new Set(valueRows.map(({ seriesId }) => seriesId))].flatMap((seriesId) => {
    const values = valueRows.filter((row) => row.seriesId === seriesId);
    const [first] = values;
    if (first === undefined) return [];
    return [
      parameterSeriesSchema.parse({
        id: seriesId,
        jurisdiction: first.jurisdictionCode,
        // The description stays in the pack; only the values are stored.
        description: seriesId,
        currency: first.currency,
        values: values.map(({ effectiveFrom, effectiveTo, amount, source }) => ({
          effectiveFrom,
          effectiveTo: effectiveTo ?? undefined,
          amount,
          source,
        })),
      }),
    ];
  });
  return { schemes, parameterSeries };
}

function isObject(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Rules are stored in domain form, where a fixed cap holds money; packs write its two fields inline. */
export function toPackForm(rules: unknown): Readonly<Record<string, unknown>> {
  const convert = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(convert);
    if (!isObject(value)) return value;
    if (value["type"] === "fixed" && isObject(value["amount"])) return { type: "fixed", ...value["amount"] };
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, convert(entry)]));
  };
  const converted = convert(rules);
  return isObject(converted) ? converted : {};
}
