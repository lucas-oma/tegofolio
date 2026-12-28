// SPDX-License-Identifier: AGPL-3.0-only
import { parseIsoDate, type IsoDate } from "@tego/core";
import { z } from "zod";

export const MAX_NOTE_LENGTH = 200;

/** Something a person put in an account with a yearly limit (ADR-0041 §6). */
export const contributionInputSchema = z
  .object({
    accountId: z.uuid(),
    householdMemberId: z.uuid(),
    contributedOn: z.string().transform((value, context): IsoDate => {
      const parsed = parseIsoDate(value);
      if (parsed.ok) return parsed.value;
      context.issues.push({ code: "custom", message: "not a date", input: value });
      return z.NEVER;
    }),
    limitYear: z
      .string()
      .regex(/^\d{4}$/)
      .transform(Number),
    amount: z.string().regex(/^(?=.*[1-9])\d{1,18}(\.\d{1,10})?$/),
    note: z.string().trim().min(1).max(MAX_NOTE_LENGTH).optional(),
  })
  // It counts for its year or the one before.
  .refine(({ contributedOn, limitYear }) => {
    const year = Number(contributedOn.slice(0, 4));
    return limitYear === year || limitYear === year - 1;
  });
export type ContributionInput = z.infer<typeof contributionInputSchema>;

export const contributionIdSchema = z.object({ contributionId: z.uuid() });

export const planTypeInputSchema = z.object({
  accountId: z.uuid(),
  /** Without one, the account stops having a limit. */
  planType: z.string().min(1).max(80).optional(),
});
export type PlanTypeInput = z.infer<typeof planTypeInputSchema>;

export const createBirthYearInputSchema = (currentYear: number) =>
  z.object({
    householdMemberId: z.uuid(),
    birthYear: z
      .string()
      .regex(/^\d{4}$/)
      .transform(Number)
      .refine((year) => year >= 1900 && year <= currentYear)
      .optional(),
  });
export type BirthYearInput = z.infer<ReturnType<typeof createBirthYearInputSchema>>;
