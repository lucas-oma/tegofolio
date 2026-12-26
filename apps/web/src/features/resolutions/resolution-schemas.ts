// SPDX-License-Identifier: AGPL-3.0-only
import { INSTITUTION_STATUSES, isCurrencyCode, type CurrencyCode } from "@tego/core";
import { z } from "zod";

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const currencyCode = z
  .string()
  .refine((value): value is CurrencyCode => isCurrencyCode(value), { message: "invalid_currency" });

/** Input to mark an institution's status for the household only. */
export const markInstitutionStatusInputSchema = z
  .object({
    institutionId: z.uuid(),
    status: z.enum(INSTITUTION_STATUSES),
    effectiveDate: isoDate,
    note: z.string().trim().min(1).max(500).optional(),
    /** For a failure: who takes over the deposits, and the exchange rates the authority set. */
    acquirerInstitutionId: z.uuid().optional(),
    exchangeRates: z
      .array(
        z.object({
          base: currencyCode,
          quote: currencyCode,
          rate: z.string().regex(/^(?=.*[1-9])\d+(\.\d+)?$/),
        }),
      )
      .max(20)
      .default([])
      .refine(
        (rates) =>
          rates.every(({ base, quote }) => base !== quote) &&
          new Set(rates.map(({ base, quote }) => [base, quote].sort().join("/"))).size === rates.length,
      ),
  })
  .refine(
    ({ status, acquirerInstitutionId, exchangeRates }) =>
      status === "in_resolution" || (acquirerInstitutionId === undefined && exchangeRates.length === 0),
  );
export type MarkInstitutionStatusInput = z.infer<typeof markInstitutionStatusInputSchema>;

const decimalAmount = z
  .string()
  .trim()
  .regex(/^\d{1,18}(\.\d{1,10})?$/);

/** The split a household confirms after a failure, per person and currency. */
export const settleInstitutionInputSchema = z.object({
  institutionId: z.uuid(),
  /** The products the person saw when confirming; if they changed since, the split is out of date. */
  positionIds: z.array(z.uuid()).min(1).max(500),
  shares: z
    .array(
      z.object({
        householdMemberId: z.uuid(),
        currency: currencyCode,
        insured: decimalAmount,
        netted: decimalAmount,
        claim: decimalAmount,
      }),
    )
    .max(200),
});
export type SettleInstitutionInput = z.infer<typeof settleInstitutionInputSchema>;

/** Input to undo a settlement. */
export const undoSettlementInputSchema = z.object({ settlementId: z.uuid() });

/** Input to undo one of the household's own markings. */
export const retractInstitutionStatusInputSchema = z.object({ eventId: z.uuid() });
