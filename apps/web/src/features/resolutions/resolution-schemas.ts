// SPDX-License-Identifier: AGPL-3.0-only
import { INSTITUTION_STATUSES, isCurrencyCode, PAYOUT_DEBT_TREATMENTS, type CurrencyCode } from "@tego/core";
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

const personalClaim = {
  settlementId: z.uuid(),
  householdMemberId: z.uuid(),
  currency: currencyCode,
};

/** Input to record money received for a claim. */
export const recordClaimPaymentInputSchema = z.object({
  ...personalClaim,
  kind: z.enum(["insurance_payout", "claim_recovery"]),
  receivedOn: isoDate,
  amount: decimalAmount,
  /** The product it arrived in, whose balance goes up. */
  depositToPositionId: z.uuid().optional(),
});
export type RecordClaimPaymentInput = z.infer<typeof recordClaimPaymentInputSchema>;

/** Input to move what a person is owed to an acquirer. */
export const transferClaimInputSchema = z.object({
  ...personalClaim,
  receivedOn: isoDate,
  amount: decimalAmount,
  acquirerInstitutionId: z.uuid(),
  destination: z.discriminatedUnion("type", [
    z.object({ type: z.literal("new_savings") }),
    /** Goes on with the terms of a deposit the settlement closed. */
    z.object({ type: z.literal("same_terms"), positionId: z.uuid() }),
    z.object({ type: z.literal("existing"), positionId: z.uuid() }),
  ]),
});
export type TransferClaimInput = z.infer<typeof transferClaimInputSchema>;

/** Input to move whole products to an acquirer. */
export const transferPositionsInputSchema = z.object({
  institutionId: z.uuid(),
  acquirerInstitutionId: z.uuid(),
  transferredOn: isoDate,
  positionIds: z
    .array(z.uuid())
    .min(1)
    .max(500)
    .transform((ids) => [...new Set(ids)]),
});
export type TransferPositionsInput = z.infer<typeof transferPositionsInputSchema>;

/** Input to undo the move of a product. */
export const undoTransferInputSchema = z.object({ positionId: z.uuid() });

/** Input to undo a payment. */
export const undoClaimPaymentInputSchema = z.object({ settlementId: z.uuid(), activityId: z.uuid() });

/** Input to set, or remove (`null`), how much of the uncovered claim a person expects to recover. */
export const setExpectedRecoveryInputSchema = z.object({
  ...personalClaim,
  expected: decimalAmount.nullable(),
});
export type SetExpectedRecoveryInput = z.infer<typeof setExpectedRecoveryInputSchema>;

/** Input to add a payout stage for the household only. */
export const addPayoutStageInputSchema = z.object({
  institutionId: z.uuid(),
  payableOn: isoDate,
  currency: currencyCode,
  cumulativeCeiling: decimalAmount,
  maximumBalance: decimalAmount.optional(),
  debtTreatment: z.enum(PAYOUT_DEBT_TREATMENTS),
  note: z.string().trim().min(1).max(500).optional(),
});
export type AddPayoutStageInput = z.infer<typeof addPayoutStageInputSchema>;

/** Input to remove one of the household's own stages. */
export const removePayoutStageInputSchema = z.object({ stageId: z.uuid() });

/** Input to undo one of the household's own markings. */
export const retractInstitutionStatusInputSchema = z.object({ eventId: z.uuid() });
