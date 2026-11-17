// SPDX-License-Identifier: AGPL-3.0-only
import {
  createMoney,
  Decimal,
  parseCurrencyCode,
  parseIsoDate,
  type CapRule,
  type CurrencyCode,
  type IsoDate,
  type SourceReference,
} from "@tego/core";
import { z } from "zod";

/** `snake_case` identifier used for ids inside packs (series, aliases, institutions…). */
export const snakeCaseIdSchema = z
  .string()
  .regex(/^[a-z][a-z0-9]*(_[a-z0-9]+)*$/, { message: "Expected a snake_case identifier" });

/** Lowercase ISO 3166-1 alpha-2 code identifying a jurisdiction pack. */
export const jurisdictionCodeSchema = z
  .string()
  .regex(/^[a-z]{2}$/, { message: "Expected a lowercase ISO 3166-1 alpha-2 code" });

/** Scheme id: `UPPERCASE-COUNTRY-ACRONYM` (country code, dash, acronym). */
export const schemeIdSchema = z
  .string()
  .regex(/^[A-Z]{2}-[A-Z0-9]+$/, { message: "Expected a scheme id like XX-ACRONYM" });

/** `YYYY-MM-DD` calendar date, parsed into an {@link IsoDate}. */
export const isoDateSchema = z.string().transform((value, context): IsoDate => {
  const parsed = parseIsoDate(value);
  if (!parsed.ok) {
    context.issues.push({ code: "custom", message: "Expected a valid YYYY-MM-DD date", input: value });
    return z.NEVER;
  }
  return parsed.value;
});

/** Active ISO 4217 currency code. */
export const currencyCodeSchema = z.string().transform((value, context): CurrencyCode => {
  const parsed = parseCurrencyCode(value);
  if (!parsed.ok) {
    context.issues.push({
      code: "custom",
      message: "Expected an active ISO 4217 currency code",
      input: value,
    });
    return z.NEVER;
  }
  return parsed.value;
});

/**
 * Decimal written as a **quoted string** (`"228300000"`, `"0.095"`). YAML numbers are rejected so that
 * values never pass through binary floating point.
 */
export const decimalStringSchema = z
  .string()
  .regex(/^-?\d+(\.\d+)?$/, { message: 'Expected a decimal written as a quoted string, e.g. "1234.50"' })
  .transform((value) => new Decimal(value));

/** Non-negative whole number (days, months). */
export const countSchema = z.number().int().nonnegative();

/**
 * Where a value comes from: `document` (a file in the pack's `legal/` folder) and/or `url`. When the
 * source isn't known yet, `todoVerify` alone is allowed; it states the open question and is listed in
 * `docs/verification.md`.
 */
export const sourceReferenceSchema = z
  .strictObject({
    document: z
      .string()
      .regex(/^legal\/[\w./-]+$/, { message: "Documents live in the pack's legal/ folder" })
      .optional(),
    url: z.url({ protocol: /^https$/ }).optional(),
    article: z.string().min(1).optional(),
    note: z.string().min(1).optional(),
    todoVerify: z.string().min(1).optional(),
  })
  .refine(
    (source) => source.document !== undefined || source.url !== undefined || source.todoVerify !== undefined,
    { message: "A source needs a document, a url, or a todo_verify saying what's missing" },
  ) satisfies z.ZodType<SourceReference>;

/** Coverage cap: a fixed amount, a multiple of a parameter series, or unlimited (ADR-0017). */
export const capRuleSchema = z.discriminatedUnion("type", [
  z
    .strictObject({ type: z.literal("fixed"), amount: decimalStringSchema, currency: currencyCodeSchema })
    .transform(({ amount, currency }) => ({ type: "fixed" as const, amount: createMoney(amount, currency) })),
  z.strictObject({ type: z.literal("unlimited") }),
  z.strictObject({
    type: z.literal("parameter_multiple"),
    multiplier: decimalStringSchema,
    parameterSeriesId: snakeCaseIdSchema,
    currency: currencyCodeSchema,
  }),
]) satisfies z.ZodType<CapRule>;
