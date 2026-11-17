// SPDX-License-Identifier: AGPL-3.0-only
import { Decimal, isCurrencyCode, type CurrencyCode } from "@tego/core";
import { z } from "zod";

const currency = z
  .string()
  .refine((value): value is CurrencyCode => isCurrencyCode(value), { message: "invalid_currency" });

/** Input to set a manual rate: 1 `base` = `rate` `quote` on `rateDate`. */
export const setManualRateInputSchema = z
  .object({
    base: currency,
    quote: currency,
    rateDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    rate: z
      .string()
      .trim()
      .regex(/^\d+(\.\d+)?$/)
      .refine((value) => new Decimal(value).greaterThan(0), { message: "must_be_positive" }),
  })
  .refine((input) => input.base !== input.quote, { message: "same_currency", path: ["quote"] });
export type SetManualRateInput = z.infer<typeof setManualRateInputSchema>;
