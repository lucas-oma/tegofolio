// SPDX-License-Identifier: AGPL-3.0-only
import { COUPON_FREQUENCIES } from "@tego/core";
import { z } from "zod";

/** Input to renew a matured deposit (amounts already normalized from the user's locale). */
export const rolloverInputSchema = z.object({
  positionId: z.uuid(),
  /** New nominal annual rate as a percentage ("9.0"). */
  annualRatePercent: z
    .string()
    .trim()
    .regex(/^\d{1,3}(\.\d{1,6})?$/),
  maturityDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  reinvestInterest: z.boolean(),
  /** The new certificate's capital, as printed on it; defaults to principal (+ final interest if reinvested). */
  principalAmount: z
    .string()
    .trim()
    .regex(/^\d+(\.\d+)?$/)
    .optional(),
  couponFrequency: z.enum(COUPON_FREQUENCIES).optional(),
});
export type RolloverInput = z.infer<typeof rolloverInputSchema>;

/** The renewed deposit whose renewal is undone. */
export const undoRenewalInputSchema = z.object({ positionId: z.uuid() });
export type UndoRenewalInput = z.infer<typeof undoRenewalInputSchema>;
