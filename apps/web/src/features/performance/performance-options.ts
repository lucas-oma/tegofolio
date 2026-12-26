// SPDX-License-Identifier: AGPL-3.0-only
import { addDays, addYears, createIsoDate, type IsoDate } from "@tego/core";
import { z } from "zod";

export const PERFORMANCE_PERIODS = ["twelve_months", "this_year", "all"] as const;
export type PerformancePeriod = (typeof PERFORMANCE_PERIODS)[number];

export const GAIN_GROUPINGS = ["product", "account", "type"] as const;
export type GainGrouping = (typeof GAIN_GROUPINGS)[number];

/** The options in the page's address; the first of each if there's none or it isn't known. */
export function parsePerformanceOptions(address: { readonly period?: unknown; readonly by?: unknown }): {
  readonly period: PerformancePeriod;
  readonly by: GainGrouping;
} {
  return {
    period: PERFORMANCE_PERIODS.find((period) => period === address.period) ?? "twelve_months",
    by: GAIN_GROUPINGS.find((grouping) => grouping === address.by) ?? "product",
  };
}

/** The day whose end a period starts from; `undefined` from the beginning. */
export function getPeriodStart(period: PerformancePeriod, asOf: IsoDate): IsoDate | undefined {
  switch (period) {
    case "twelve_months":
      return addYears(asOf, -1);
    case "this_year": {
      const firstDay = createIsoDate({ year: Number(asOf.slice(0, 4)), month: 1, day: 1 });
      return firstDay.ok ? addDays(firstDay.value, -1) : undefined;
    }
    case "all":
      return undefined;
  }
}

/** A yearly rate typed as a percentage, with a point or a comma: `4,5` is 4.5%. */
export const riskFreeRateSchema = z
  .string()
  .trim()
  .regex(/^\d{1,2}([.,]\d{1,4})?$/, { error: "Expected a percentage like 4.5" })
  .transform((value) => value.replace(",", "."));
