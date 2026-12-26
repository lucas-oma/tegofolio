// SPDX-License-Identifier: AGPL-3.0-only
import {
  ACCOUNT_KINDS,
  COUPON_FREQUENCIES,
  INSTITUTION_TYPES,
  INSTRUMENT_TYPES,
  isCurrencyCode,
  PAYOUT_DEBT_TREATMENTS,
} from "@tego/core";
import { z } from "zod";

import { snakeCaseIdSchema } from "./common";

/** A text in every language of the pack, by language (`es`, `en`…). */
const localizedTextSchema = z.record(z.string().regex(/^[a-z]{2}$/), z.string().min(1).max(120));
/** Kept as text: the services that create the products parse it. */
const decimalTextSchema = z.string().regex(/^\d+(\.\d+)?$/);
const currencyTextSchema = z.string().refine((value): boolean => isCurrencyCode(value));
/** Dates are counted back from the day the example is opened, so it never gets old. */
const daysAgoSchema = z.number().int().min(0).max(3660);

const productBase = {
  /** For a payment that arrives in it. */
  id: snakeCaseIdSchema,
  name: localizedTextSchema,
  currency: currencyTextSchema,
};

const demoProductSchema = z.discriminatedUnion("type", [
  z.strictObject({
    ...productBase,
    type: z.literal("balance"),
    /** A product of the pack, or a generic type. */
    alias: snakeCaseIdSchema.optional(),
    instrumentType: z.enum(INSTRUMENT_TYPES),
    principal: decimalTextSchema,
    /** For a debt: the part past due. */
    overdue: decimalTextSchema.optional(),
    daysAgo: daysAgoSchema,
  }),
  z.strictObject({
    ...productBase,
    type: z.literal("deposit"),
    /** A product of the pack with usual terms, which complete these. */
    alias: snakeCaseIdSchema,
    principal: decimalTextSchema,
    annualRatePercent: decimalTextSchema,
    startDaysAgo: daysAgoSchema,
    termMonths: z.number().int().min(1).max(120),
    couponFrequency: z.enum(COUPON_FREQUENCIES).optional(),
  }),
]);

const demoFailureSchema = z.strictObject({
  institution: snakeCaseIdSchema,
  daysAgo: daysAgoSchema,
  outcome: z.discriminatedUnion("type", [
    /** Its products moved to another institution. */
    z.strictObject({ type: z.literal("transferred"), acquirer: snakeCaseIdSchema, daysAgo: daysAgoSchema }),
    /** The household confirmed the split and started to be paid. */
    z.strictObject({
      type: z.literal("settled"),
      currency: currencyTextSchema,
      payouts: z.array(
        z.strictObject({
          daysAgo: daysAgoSchema,
          amount: decimalTextSchema,
          depositTo: snakeCaseIdSchema,
        }),
      ),
      /** Payments announced in parts; a negative `daysAgo` is still to come. */
      stages: z.array(
        z.strictObject({
          daysAgo: z.number().int().min(-3660).max(3660),
          cumulativeCeiling: decimalTextSchema,
          debtTreatment: z.enum(PAYOUT_DEBT_TREATMENTS),
        }),
      ),
    }),
  ]),
});

/**
 * `demo/household.yaml`: the example household of a pack (ADR-0032). Institutions are invented, and nothing in
 * it is a rule: insurance is worked out with the pack's own schemes.
 */
export const demoHouseholdSchema = z.strictObject({
  householdName: localizedTextSchema,
  institutions: z
    .array(
      z.strictObject({ id: snakeCaseIdSchema, name: localizedTextSchema, type: z.enum(INSTITUTION_TYPES) }),
    )
    .min(1),
  /** 1 `base` = `rate` `quote`. */
  exchangeRates: z
    .array(
      z.strictObject({
        base: currencyTextSchema,
        quote: currencyTextSchema,
        rate: decimalTextSchema,
        daysAgo: daysAgoSchema,
      }),
    )
    .default([]),
  accounts: z
    .array(
      z.strictObject({
        name: localizedTextSchema,
        kind: z.enum(ACCOUNT_KINDS),
        /** Omitted for cash at home. */
        institution: snakeCaseIdSchema.optional(),
        ownershipCategory: snakeCaseIdSchema.optional(),
        /** Other people of the household who own it too. */
        coOwners: z.array(z.string().min(1).max(120)).default([]),
        products: z.array(demoProductSchema).min(1),
      }),
    )
    .min(1),
  failures: z.array(demoFailureSchema).default([]),
});
export type DemoHousehold = z.infer<typeof demoHouseholdSchema>;
export type DemoProduct = z.infer<typeof demoProductSchema>;
export type DemoFailure = z.infer<typeof demoFailureSchema>;
