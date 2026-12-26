// SPDX-License-Identifier: AGPL-3.0-only
import { isCurrencyCode, UNIT_INSTRUMENT_TYPES, type CurrencyCode } from "@tego/core";
import { z } from "zod";

/** Non-negative decimal written as text, with the digits the database keeps; never a float. */
const decimal = z
  .string()
  .trim()
  .regex(/^\d{1,18}(\.\d{1,10})?$/);
const positive = decimal.refine((value) => /[1-9]/.test(value), { error: "must_be_positive" });
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

/** Input to add a share, fund or coin: how many units, and what they cost if it's known. */
export const addInvestmentInputSchema = z.object({
  accountId: z.uuid(),
  instrumentType: z.enum(UNIT_INSTRUMENT_TYPES),
  /** Local product name from the institution's pack; omitted for generic products. */
  aliasKey: z
    .string()
    .regex(/^[a-z][a-z0-9_]*$/)
    .optional(),
  name: z.string().trim().min(1).max(120),
  symbol: z.string().trim().min(1).max(30).optional(),
  currency: z
    .string()
    .refine((value): value is CurrencyCode => isCurrencyCode(value), { error: "invalid_currency" }),
  date: isoDate,
  quantity: positive,
  /** Total paid for all of them, fees included. */
  cost: decimal.optional(),
  /** Of one unit today. */
  price: decimal.optional(),
});
export type AddInvestmentInput = z.infer<typeof addInvestmentInputSchema>;

const entry = { positionId: z.uuid(), date: isoDate };
/** The product the money came from or went to, if the person says so. */
const withMoney = { ...entry, moneyPositionId: z.uuid().optional() };

/** Input to record something that happened to an investment. */
export const recordInvestmentEntryInputSchema = z.discriminatedUnion("type", [
  z.object({
    ...withMoney,
    type: z.enum(["buy", "sell"]),
    quantity: positive,
    /** Total for all the units, before the fee. */
    amount: decimal,
    fee: decimal.optional(),
  }),
  z.object({ ...entry, type: z.literal("split"), ratio: positive }),
  z.object({ ...withMoney, type: z.enum(["dividend", "fee"]), amount: positive }),
]);
export type RecordInvestmentEntryInput = z.infer<typeof recordInvestmentEntryInputSchema>;

/** Input to undo something recorded. */
export const undoInvestmentEntryInputSchema = z.object({ positionId: z.uuid(), activityId: z.uuid() });
export type UndoInvestmentEntryInput = z.infer<typeof undoInvestmentEntryInputSchema>;

/** Input to say how many units there are, when purchases and sales aren't recorded. */
export const setUnitsInputSchema = z.object({
  positionId: z.uuid(),
  date: isoDate,
  quantity: decimal,
  cost: decimal.optional(),
});
export type SetUnitsInput = z.infer<typeof setUnitsInputSchema>;

/** Input to type what one unit was worth on a date. */
export const setPriceInputSchema = z.object({ positionId: z.uuid(), date: isoDate, price: decimal });
export type SetPriceInput = z.infer<typeof setPriceInputSchema>;
