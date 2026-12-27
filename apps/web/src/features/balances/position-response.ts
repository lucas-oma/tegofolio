// SPDX-License-Identifier: AGPL-3.0-only
import { INSTRUMENT_TYPES, PHYSICAL_ASSET_TYPES } from "@tego/core";
import { z } from "zod";

import { moneySchema, toMoneyJson } from "../../server/api/money-json";
import { type HouseholdCoverage } from "../insurance-coverage/coverage-service";

/** An open position (what the app calls a product) or a debt, as returned by the public API. */
export const positionResponseSchema = z.object({
  id: z.uuid(),
  accountId: z.uuid().nullable().describe("null for property and valuables, which are in no account"),
  name: z.string(),
  instrumentType: z.enum(INSTRUMENT_TYPES).describe("`liability` is a debt: its value is what's owed"),
  currency: z.string().length(3),
  value: moneySchema
    .nullable()
    .describe("The household's part, today. null when it can't be worked out, e.g. without a price"),
  valueRecordedOn: z.iso
    .date()
    .nullable()
    .describe("Date of the balance or price behind the value; null when it comes from the product's terms"),
  maturityDate: z.iso.date().nullable(),
  isFrozen: z.boolean().describe("Its institution failed: the value is from that day, not what will be paid"),
});

/** Open positions in the order they were added, valued like in the app. */
export function toPositionResponses(coverage: HouseholdCoverage) {
  const values = new Map(coverage.holdings.map(({ positionId, value }) => [positionId, value]));
  return [...coverage.positions.values()].map(({ positionId, accountId, instrument, latest }) => {
    const value = values.get(positionId);
    return {
      id: positionId,
      accountId: PHYSICAL_ASSET_TYPES.some((type) => type === instrument.instrumentType) ? null : accountId,
      name: instrument.name,
      instrumentType: instrument.instrumentType,
      currency: instrument.currency,
      value: value === undefined ? null : toMoneyJson(value),
      valueRecordedOn: instrument.valuationMode === "accrual" ? null : (latest?.asOfDate ?? null),
      maturityDate: instrument.maturityDate,
      isFrozen: coverage.frozen.has(positionId),
    };
  });
}
