// SPDX-License-Identifier: AGPL-3.0-only
import {
  BUSINESS_DAY_CONVENTIONS,
  COMPOUNDING_METHODS,
  COUPON_FREQUENCIES,
  createMoney,
  DAY_COUNT_CONVENTIONS,
  INSTITUTION_TYPES,
  INSTRUMENT_TYPES,
  type ContributionLimit,
  type ParameterSeries,
} from "@tego/core";
import { z } from "zod";

import {
  currencyCodeSchema,
  decimalStringSchema,
  isoDateSchema,
  jurisdictionCodeSchema,
  snakeCaseIdSchema,
  sourceReferenceSchema,
} from "./common";

/** `pack.yaml`: identity and metadata of a jurisdiction pack. */
export const packManifestSchema = z.strictObject({
  code: jurisdictionCodeSchema,
  currency: currencyCodeSchema,
  /** BCP 47 locale used for the pack's own default wording, e.g. `es-PY`. */
  defaultLocale: z.string().regex(/^[a-z]{2}(-[A-Z]{2})?$/, { error: "Expected a locale like es-PY" }),
  version: z.string().regex(/^\d+\.\d+\.\d+$/, { error: "Expected a semantic version" }),
  status: z.enum(["draft", "beta", "stable"]),
  maintainers: z.array(z.string().min(1)),
  /**
   * The official reference rates for converting into the pack's currency (ADR-0022): fetched daily by the
   * `fx` job and shared by every household. Optional; without it, households enter rates themselves.
   */
  officialFx: z
    .strictObject({
      /** Generic provider implementation in `@tego/providers`. */
      provider: z.literal("frankfurter"),
      /** Stable id recorded as the `source` of every rate (e.g. `frankfurter_bcp`). */
      providerId: snakeCaseIdSchema,
      /** The upstream publisher inside the provider (e.g. a central bank's code). */
      upstream: z.string().regex(/^[A-Z0-9_]+$/),
      /** Currencies converted into the pack's currency. */
      baseCurrencies: z.array(currencyCodeSchema).min(1),
      source: sourceReferenceSchema,
    })
    .optional(),
});
export type PackManifest = z.infer<typeof packManifestSchema>;

/** `parameters/<series-id>.yaml`: an effective-dated series (amounts in one currency). */
export const parameterSeriesSchema = z
  .strictObject({
    id: snakeCaseIdSchema,
    jurisdiction: jurisdictionCodeSchema,
    description: z.string().min(1),
    currency: currencyCodeSchema,
    values: z
      .array(
        z.strictObject({
          effectiveFrom: isoDateSchema,
          effectiveTo: isoDateSchema.optional(),
          amount: decimalStringSchema,
          source: sourceReferenceSchema,
        }),
      )
      .min(1),
  })
  .superRefine((series, context) => {
    series.values.forEach((value, index) => {
      if (value.effectiveTo !== undefined && value.effectiveTo < value.effectiveFrom) {
        context.addIssue({
          code: "custom",
          path: ["values", index, "effectiveTo"],
          message: "effectiveTo is before effectiveFrom",
        });
      }
      const previous = index > 0 ? series.values[index - 1] : undefined;
      if (
        previous !== undefined &&
        (previous.effectiveTo === undefined || previous.effectiveTo >= value.effectiveFrom)
      ) {
        context.addIssue({
          code: "custom",
          path: ["values", index, "effectiveFrom"],
          message: "Values must be sorted and must not overlap",
        });
      }
    });
  })
  .transform((series) => ({
    ...series,
    values: series.values.map(({ amount, ...rest }) => ({
      ...rest,
      amount: createMoney(amount, series.currency),
    })),
  })) satisfies z.ZodType<ParameterSeries>;

/** `institutions.yaml`: seed list of institutions in the jurisdiction. */
export const institutionsFileSchema = z.strictObject({
  source: sourceReferenceSchema,
  institutions: z.array(
    z.strictObject({
      id: snakeCaseIdSchema,
      name: z.string().min(1),
      type: z.enum(INSTITUTION_TYPES),
      regulator: z.string().min(1).optional(),
      groupId: snakeCaseIdSchema.optional(),
      source: sourceReferenceSchema.optional(),
    }),
  ),
});
export type InstitutionsFile = z.infer<typeof institutionsFileSchema>;

/**
 * `institution-directory.json` (optional): a long official list to search when adding an institution
 * (ADR-0035). Its entries only fill in a form; they aren't stored in the database. In the order to suggest.
 */
export const institutionDirectorySchema = z.strictObject({
  source: sourceReferenceSchema,
  retrievedOn: isoDateSchema,
  institutions: z.array(
    z.strictObject({
      name: z.string().min(1),
      /** What tells apart institutions with the same name, e.g. the city of the main office. */
      place: z.string().min(1),
      type: z.enum(INSTITUTION_TYPES),
    }),
  ),
});
export type InstitutionDirectory = z.infer<typeof institutionDirectorySchema>;

/**
 * `price-index.json` (optional): the official consumer price index of the pack's currency, to compare what
 * the household's money did with inflation (ADR-0037 §5). A month the source didn't publish is left out.
 */
export const priceIndexSchema = z.strictObject({
  /** The office that publishes it, credited where its figures are used. */
  publisher: z.string().min(1),
  source: sourceReferenceSchema,
  retrievedOn: isoDateSchema,
  months: z
    .array(
      z.strictObject({
        month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, { error: "Expected a month like 2026-11" }),
        value: decimalStringSchema.refine((value) => value.greaterThan(0), {
          error: "Expected more than zero",
        }),
      }),
    )
    .min(1)
    .refine((months) => months.every(({ month }, index) => month > (months[index - 1]?.month ?? "")), {
      error: "Months go in order, each one once",
    }),
});
export type PriceIndex = z.infer<typeof priceIndexSchema>;

/** `instrument-aliases.yaml`: local product names mapped to core instrument types. */
/**
 * The usual technical terms of a local fixed-rate product (ADR-0021). They prefill the "add deposit" form
 * and the user can change every one to match their receipt, so they're conventions, not rules; each still
 * needs a source or a `todo_verify`.
 */
export const fixedRateTermDefaultsSchema = z.strictObject({
  couponFrequency: z.enum(COUPON_FREQUENCIES),
  dayCount: z.enum(DAY_COUNT_CONVENTIONS),
  compounding: z.enum(COMPOUNDING_METHODS),
  businessDayConvention: z.enum(BUSINESS_DAY_CONVENTIONS),
  /** A calendar id in this pack's `calendars/`. */
  calendar: snakeCaseIdSchema,
  earlyRedemption: z.discriminatedUnion("type", [
    z.strictObject({ type: z.literal("not_allowed") }),
    z.strictObject({ type: z.literal("forfeit_interest_days"), days: z.number().int().min(1).max(3660) }),
    z.strictObject({ type: z.literal("reduced_rate"), rate: z.string().regex(/^\d+(\.\d+)?$/) }),
    z.strictObject({
      type: z.literal("forfeit_accrued_fraction"),
      fraction: z.string().regex(/^(0(\.\d+)?|1(\.0+)?)$/),
    }),
  ]),
  source: sourceReferenceSchema,
});
export type FixedRateTermDefaults = z.infer<typeof fixedRateTermDefaultsSchema>;

export const instrumentAliasesFileSchema = z.strictObject({
  aliases: z
    .array(
      z.strictObject({
        id: snakeCaseIdSchema,
        instrumentType: z.enum(INSTRUMENT_TYPES),
        source: sourceReferenceSchema.optional(),
        termDefaults: fixedRateTermDefaultsSchema.optional(),
      }),
    )
    .min(1),
});
export type InstrumentAliasesFile = z.infer<typeof instrumentAliasesFileSchema>;

/** `calendars/<calendar-id>.yaml`: non-business days for business-day adjustment. */
export const holidayCalendarSchema = z.strictObject({
  id: snakeCaseIdSchema,
  description: z.string().min(1),
  source: sourceReferenceSchema,
  /** Saturdays and Sundays are weekend days in every calendar unless listed otherwise here. */
  weekendDays: z.array(z.number().int().min(1).max(7)).default([6, 7]),
  holidays: z.array(z.strictObject({ date: isoDateSchema, label: z.string().min(1) })),
});
export type HolidayCalendar = z.infer<typeof holidayCalendarSchema>;

const ageSchema = z.number().int().min(0).max(120);

/** The limit of one year. Each age has at most one extra. */
const contributionLimitYearSchema = z
  .strictObject({
    year: z.number().int().min(1900).max(2200),
    amount: decimalStringSchema,
    ageExtras: z
      .array(
        z
          .strictObject({ fromAge: ageSchema, toAge: ageSchema.optional(), amount: decimalStringSchema })
          .refine(({ fromAge, toAge }) => toAge === undefined || toAge >= fromAge, {
            error: "to_age can't be before from_age",
          }),
      )
      .default([]),
    source: sourceReferenceSchema,
  })
  .refine(
    ({ ageExtras }) =>
      ageExtras.every((extra, index) => {
        const next = ageExtras[index + 1];
        return next === undefined || (extra.toAge !== undefined && extra.toAge < next.fromAge);
      }),
    { error: "Ages must go in order and must not overlap" },
  );

/**
 * `contribution-limits.yaml`: the most a person can put in each year in tax-advantaged accounts. The plan types
 * of a limit share it (ADR-0041 §6).
 */
export const contributionLimitsFileSchema = z.strictObject({
  limits: z.array(
    z
      .strictObject({
        id: snakeCaseIdSchema,
        planTypes: z.array(snakeCaseIdSchema).min(1),
        currency: currencyCodeSchema,
        years: z.array(contributionLimitYearSchema).min(1),
      })
      .refine(({ years }) => new Set(years.map(({ year }) => year)).size === years.length, {
        error: "Each year can only be there once",
      })
      .transform(({ currency, years, ...rest }) => ({
        ...rest,
        years: years.map(({ amount, ...year }) => ({ ...year, amount: createMoney(amount, currency) })),
      })),
  ),
}) satisfies z.ZodType<{ limits: ContributionLimit[] }>;
export type ContributionLimitsFile = z.infer<typeof contributionLimitsFileSchema>;

/**
 * `i18n/<locale>.json`: the pack's translatable labels. Keys are pack ids (aliases, institution types,
 * schemes); they're data, so they keep their original `snake_case`/`UPPER-CASE` form.
 */
export const packMessagesSchema = z.strictObject({
  instrumentAliases: z.record(snakeCaseIdSchema, z.string().min(1)),
  /** Display names of the pack's providers, by provider id (e.g. "BCP vía Frankfurter"). */
  providers: z.record(snakeCaseIdSchema, z.string().min(1)).default({}),
  /** Display names of the ownership categories its schemes use, by category id. */
  ownershipCategories: z.record(snakeCaseIdSchema, z.string().min(1)).default({}),
  /** Display names of the plan types and limits in `contribution-limits.yaml`, by id. */
  planTypes: z.record(snakeCaseIdSchema, z.string().min(1)).default({}),
  contributionLimits: z.record(snakeCaseIdSchema, z.string().min(1)).default({}),
  schemes: z.record(z.string(), z.strictObject({ name: z.string().min(1), shortName: z.string().min(1) })),
});
export type PackMessages = z.infer<typeof packMessagesSchema>;
