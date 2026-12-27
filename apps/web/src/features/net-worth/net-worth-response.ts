// SPDX-License-Identifier: AGPL-3.0-only
import { type IsoDate } from "@tego/core";
import { z } from "zod";

import { moneySchema, toMoneyJson } from "../../server/api/money-json";
import { type NetWorthSummary } from "./net-worth-service";

/** The household's net worth, as returned by the public API. */
export const netWorthResponseSchema = z.object({
  asOf: z.iso.date(),
  total: moneySchema.describe("Everything in the main currency, debts subtracted"),
  byCurrency: z.array(moneySchema).describe("Totals in each original currency"),
  rates: z
    .array(
      z.object({
        base: z.string().length(3),
        quote: z.string().length(3),
        rate: z.string().describe("Decimal string: units of `quote` for one of `base`"),
        rateDate: z.iso.date(),
        origin: z.enum(["provider", "manual"]),
        source: z.string(),
      }),
    )
    .describe("The exchange rates used"),
  failedInstitutions: z
    .array(
      z.object({
        name: z.string(),
        resolutionDate: z.iso.date(),
        isComplete: z
          .boolean()
          .describe("false when the split can't be worked out yet; the full value then counts"),
        insured: z.array(moneySchema).describe("What the insurance is estimated to pay; counted in `total`"),
        toClaim: z.array(moneySchema).describe("Left to claim; not counted in `total`"),
      }),
    )
    .describe("Institutions that failed with the household's money, and how it was counted"),
});

export function toNetWorthResponse(netWorth: NetWorthSummary, asOf: IsoDate) {
  return {
    asOf,
    total: toMoneyJson(netWorth.total),
    byCurrency: netWorth.byCurrency.map(toMoneyJson),
    rates: netWorth.rates.map(({ base, quote, rate, rateDate, origin, source }) => ({
      base,
      quote,
      rate,
      rateDate,
      origin,
      source,
    })),
    failedInstitutions: netWorth.frozen.map(({ name, resolution, isComplete, insured, toClaim }) => ({
      name,
      resolutionDate: resolution.resolutionDate,
      isComplete,
      insured: insured.map(toMoneyJson),
      toClaim: toClaim.map(toMoneyJson),
    })),
  };
}
