// SPDX-License-Identifier: AGPL-3.0-only
import { DEPOSIT_PURPOSES, type DepositorExclusion, type InstrumentType } from "@tego/core";
import { z } from "zod";

/** Products whose purpose can matter for coverage. */
const DEPOSIT_TYPES: readonly InstrumentType[] = [
  "time_deposit",
  "savings_account",
  "checking_account",
  "cooperative_deposit",
];

/** Whether a product is a deposit, so its purpose can matter for coverage. */
export function isDepositType(instrumentType: string): boolean {
  return DEPOSIT_TYPES.some((type) => type === instrumentType);
}

/** Exclusions a household can declare. Fraud is for a scheme to decide, so nobody is asked about it. */
export const DECLARABLE_EXCLUSIONS = [
  "managers_and_directors",
  "related_parties",
  "controlling_shareholders",
] as const satisfies readonly DepositorExclusion[];

/** Input to set (or clear) what a deposit is for. */
export const setDepositPurposeInputSchema = z.object({
  positionId: z.uuid(),
  depositPurpose: z.enum(DEPOSIT_PURPOSES).nullable(),
});
export type SetDepositPurposeInput = z.infer<typeof setDepositPurposeInputSchema>;

/** Input to record whether a time deposit was bought from another holder. */
export const setSecondaryMarketAcquisitionInputSchema = z.object({
  positionId: z.uuid(),
  isSecondaryMarketAcquisition: z.boolean(),
});
export type SetSecondaryMarketAcquisitionInput = z.infer<typeof setSecondaryMarketAcquisitionInputSchema>;

/** Input to declare a member's links with an institution; it replaces what was declared before. */
export const setDepositorExclusionsInputSchema = z.object({
  householdMemberId: z.uuid(),
  institutionId: z.uuid(),
  exclusions: z.array(z.enum(DECLARABLE_EXCLUSIONS)),
});
export type SetDepositorExclusionsInput = z.infer<typeof setDepositorExclusionsInputSchema>;

/** Input to set (or clear) the ownership category some schemes set their cap by. */
export const setOwnershipCategoryInputSchema = z.object({
  accountId: z.uuid(),
  ownershipCategory: z.string().min(1).max(100).nullable(),
});
export type SetOwnershipCategoryInput = z.infer<typeof setOwnershipCategoryInputSchema>;
