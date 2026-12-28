// SPDX-License-Identifier: AGPL-3.0-only
import { Decimal, isCurrencyCode, type CurrencyCode } from "@tego/core";
import { z } from "zod";

/** The most years ahead a plan can look. */
export const MAX_PLAN_YEARS = 100;

const amount = z.string().regex(/^\d{1,18}(\.\d{1,10})?$/);
/** A fraction between −100% and 100%. */
const rate = z
  .string()
  .regex(/^-?0(\.\d{1,10})?$/)
  .refine((value) => new Decimal(value).abs().lessThan(1));
const year = z
  .string()
  .regex(/^\d{4}$/)
  .transform(Number);

/** What a household assumes about its retirement (ADR-0041 §5). `currentYear` comes from the business date. */
export const createRetirementPlanSchema = (currentYear: number) =>
  z
    .object({
      retirementYear: year.refine((value) => value >= 1900 && value <= currentYear + MAX_PLAN_YEARS),
      lastYear: year.refine((value) => value >= currentYear && value <= currentYear + MAX_PLAN_YEARS),
      currency: z.string().refine((value): value is CurrencyCode => isCurrencyCode(value)),
      yearlySpending: amount.refine((value) => new Decimal(value).greaterThan(0)),
      yearlyIncome: amount,
      monthlySaving: amount,
      annualReturn: rate,
      annualVolatility: rate.refine((value) => !new Decimal(value).isNegative()),
      inflation: rate,
    })
    .refine(({ retirementYear, lastYear }) => lastYear >= retirementYear);
export type RetirementPlanInput = z.infer<ReturnType<typeof createRetirementPlanSchema>>;
