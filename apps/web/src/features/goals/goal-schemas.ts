// SPDX-License-Identifier: AGPL-3.0-only
import { isCurrencyCode, parseIsoDate, type CurrencyCode } from "@tego/core";
import { z } from "zod";

export const MAX_GOAL_NAME_LENGTH = 80;

/** What a household says about a goal (ADR-0041 §4). */
export const goalInputSchema = z.object({
  name: z.string().trim().min(1).max(MAX_GOAL_NAME_LENGTH),
  targetAmount: z.string().regex(/^(?=.*[1-9])\d{1,18}(\.\d{1,10})?$/),
  currency: z.string().refine((value): value is CurrencyCode => isCurrencyCode(value)),
  targetDate: z.string().refine((value) => parseIsoDate(value).ok),
  /** What the money is expected to earn a year, in percent. Optional. */
  annualReturnPercent: z
    .string()
    .regex(/^\d{1,2}(\.\d{1,4})?$/)
    .optional(),
  /** The accounts that count, and how much of each. */
  accounts: z
    .array(
      z.object({
        accountId: z.uuid(),
        percent: z
          .string()
          .regex(/^\d{1,3}(\.\d{1,4})?$/)
          .refine((value) => Number(value) > 0 && Number(value) <= 100),
      }),
    )
    .max(200)
    .refine((entries) => new Set(entries.map(({ accountId }) => accountId)).size === entries.length),
});
export type GoalInput = z.infer<typeof goalInputSchema>;

export const goalIdSchema = z.object({ goalId: z.uuid() });
