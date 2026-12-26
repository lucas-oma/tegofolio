// SPDX-License-Identifier: AGPL-3.0-only
import { INSTRUMENT_TYPES, isCurrencyCode, type CurrencyCode } from "@tego/core";
import { z } from "zod";

/** Non-negative decimal written as text (e.g. "300000000" or "1250.50"); never a float. */
const decimalAmount = z
  .string()
  .trim()
  .regex(/^\d+(\.\d+)?$/);
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

/** Input to add a balance (balances-only tracking). */
export const addBalanceInputSchema = z.object({
  accountId: z.uuid(),
  instrumentType: z.enum(INSTRUMENT_TYPES),
  /** Local product name from the institution's pack (e.g. `cda`); omitted for generic products. */
  aliasKey: z
    .string()
    .regex(/^[a-z][a-z0-9_]*$/)
    .optional(),
  name: z.string().trim().min(1).max(120),
  /** Who owes a deposit or bond, when it isn't the account's institution. */
  issuerInstitutionId: z.uuid().optional(),
  currency: z
    .string()
    .refine((value): value is CurrencyCode => isCurrencyCode(value), { message: "invalid_currency" }),
  asOfDate: isoDate,
  principalAmount: decimalAmount,
  accruedInterestAmount: decimalAmount.optional(),
  /** For a debt: the part past due. */
  overdueAmount: decimalAmount.optional(),
  maturityDate: isoDate.optional(),
  /** Nominal annual rate as a percentage typed by the user ("9.5"); stored as a fraction. */
  annualRatePercent: z
    .string()
    .trim()
    .regex(/^\d{1,3}(\.\d{1,6})?$/)
    .optional(),
});
export type AddBalanceInput = z.infer<typeof addBalanceInputSchema>;

/** Input to update a balance on a date. */
export const recordBalanceInputSchema = z.object({
  positionId: z.uuid(),
  asOfDate: isoDate,
  principalAmount: decimalAmount,
  accruedInterestAmount: decimalAmount.optional(),
  overdueAmount: decimalAmount.optional(),
});
export type RecordBalanceInput = z.infer<typeof recordBalanceInputSchema>;
