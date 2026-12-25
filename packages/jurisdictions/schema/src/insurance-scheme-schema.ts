// SPDX-License-Identifier: AGPL-3.0-only
import {
  DEBT_NETTING_RULES,
  AGGREGATION_METHODS,
  COINSURANCE_BASES,
  COVERAGE_SCOPES,
  COVERED_BASES,
  DEPOSIT_PURPOSES,
  DEPOSITOR_EXCLUSIONS,
  FX_CONVERSION_DATES,
  INSTITUTION_TYPES,
  INSTRUMENT_TYPES,
  JOINT_ACCOUNT_METHODS,
  PAYOUT_CURRENCY_RULES,
  PAYOUT_ORDERINGS,
  RESOLUTION_MECHANISMS,
  SCHEME_OVERRIDE_TYPES,
  type InsuranceScheme,
  type SchemeOverride,
  type SchemeVersion,
} from "@tego/core";
import { z } from "zod";

import {
  capRuleSchema,
  countSchema,
  decimalStringSchema,
  isoDateSchema,
  jurisdictionCodeSchema,
  schemeIdSchema,
  snakeCaseIdSchema,
  sourceReferenceSchema,
} from "./common";

const instrumentTypeSchema = z.enum(INSTRUMENT_TYPES);
const institutionTypeSchema = z.enum(INSTITUTION_TYPES);

/** Rule keys of a version that aren't rules themselves and therefore need no source. */
const NON_RULE_KEYS: ReadonlySet<string> = new Set(["effectiveFrom", "effectiveTo", "sources"]);

/**
 * One complete scheme version. Every rule present must have an entry in `sources`, and no source may
 * point at a rule that doesn't exist.
 */
export const schemeVersionSchema = z
  .strictObject({
    effectiveFrom: isoDateSchema,
    effectiveTo: isoDateSchema.optional(),
    cap: capRuleSchema,
    coinsurance: z
      .strictObject({
        ratio: decimalStringSchema.refine((ratio) => ratio.greaterThan(0) && ratio.lessThanOrEqualTo(1), {
          message: 'Co-insurance ratio must be a fraction in (0, 1], e.g. "0.9"',
        }),
        appliesTo: z.enum(COINSURANCE_BASES),
      })
      .optional(),
    scope: z.enum(COVERAGE_SCOPES),
    aggregation: z.enum(AGGREGATION_METHODS),
    debtNetting: z.enum(DEBT_NETTING_RULES),
    coveredBase: z.enum(COVERED_BASES),
    jointAccounts: z.strictObject({ method: z.enum(JOINT_ACCOUNT_METHODS) }),
    ownershipCategories: z
      .array(z.strictObject({ id: snakeCaseIdSchema, cap: capRuleSchema }))
      .min(1)
      .optional(),
    coveredInstrumentTypes: z.array(instrumentTypeSchema).min(1),
    excludedInstrumentTypes: z.array(instrumentTypeSchema),
    subCaps: z
      .array(
        z.strictObject({
          id: snakeCaseIdSchema,
          instrumentTypes: z.array(instrumentTypeSchema).min(1),
          cap: capRuleSchema,
        }),
      )
      .min(1)
      .optional(),
    excludedParties: z.array(z.enum(DEPOSITOR_EXCLUSIONS)),
    fullCoverageExceptions: z.array(z.enum(DEPOSIT_PURPOSES)),
    globalLimits: z
      .array(
        z.strictObject({ id: snakeCaseIdSchema, cap: capRuleSchema, periodMonths: countSchema.positive() }),
      )
      .min(1)
      .optional(),
    payoutCurrency: z.enum(PAYOUT_CURRENCY_RULES),
    capFxConversion: z
      .strictObject({ rateSource: snakeCaseIdSchema, at: z.enum(FX_CONVERSION_DATES) })
      .optional(),
    payoutDeadlineDays: countSchema.optional(),
    payoutDeadlineExtensionDays: countSchema.optional(),
    resolutionMechanisms: z.array(z.enum(RESOLUTION_MECHANISMS)).min(1),
    payoutOrdering: z.enum(PAYOUT_ORDERINGS).optional(),
    memberInstitutionTypes: z.array(institutionTypeSchema),
    memberOverrides: z.array(z.strictObject({ institutionId: snakeCaseIdSchema, isMember: z.boolean() })),
    sources: z.record(z.string(), sourceReferenceSchema),
  })
  .superRefine((version, context) => {
    if (version.effectiveTo !== undefined && version.effectiveTo < version.effectiveFrom) {
      context.addIssue({
        code: "custom",
        path: ["effectiveTo"],
        message: "effectiveTo is before effectiveFrom",
      });
    }
    const ruleKeys = Object.keys(version).filter((key) => !NON_RULE_KEYS.has(key));
    for (const key of ruleKeys) {
      if (!Object.hasOwn(version.sources, key)) {
        context.addIssue({ code: "custom", path: ["sources", key], message: `Rule "${key}" has no source` });
      }
    }
    for (const key of Object.keys(version.sources)) {
      if (!ruleKeys.includes(key)) {
        context.addIssue({
          code: "custom",
          path: ["sources", key],
          message: `Source for unknown rule "${key}"`,
        });
      }
    }
    const covered = new Set(version.coveredInstrumentTypes);
    for (const type of version.excludedInstrumentTypes) {
      if (covered.has(type)) {
        context.addIssue({
          code: "custom",
          path: ["excludedInstrumentTypes"],
          message: `"${type}" is both covered and excluded`,
        });
      }
    }
    if (version.scope === "per_person_per_ownership_category" && version.ownershipCategories === undefined) {
      context.addIssue({
        code: "custom",
        path: ["ownershipCategories"],
        message: "Scope per_person_per_ownership_category requires ownershipCategories",
      });
    }
  }) satisfies z.ZodType<SchemeVersion>;

/** A time-bounded override event. */
export const schemeOverrideSchema = z
  .strictObject({
    id: snakeCaseIdSchema,
    type: z.enum(SCHEME_OVERRIDE_TYPES),
    effectiveFrom: isoDateSchema,
    effectiveTo: isoDateSchema.optional(),
    cap: capRuleSchema.optional(),
    excludedParties: z.array(z.enum(DEPOSITOR_EXCLUSIONS)),
    source: sourceReferenceSchema,
  })
  .refine((override) => override.type !== "cap_override" || override.cap !== undefined, {
    message: "A cap_override needs a cap",
    path: ["cap"],
  }) satisfies z.ZodType<SchemeOverride>;

/** A scheme file (`schemes/<scheme-id>.yaml`): metadata plus complete, non-overlapping versions. */
export const insuranceSchemeSchema = z
  .strictObject({
    id: schemeIdSchema,
    jurisdiction: jurisdictionCodeSchema,
    name: z.string().min(1),
    law: z.string().min(1),
    administrator: z.string().min(1),
    source: sourceReferenceSchema,
    versions: z.array(schemeVersionSchema).min(1),
    overrides: z.array(schemeOverrideSchema),
  })
  .superRefine((scheme, context) => {
    scheme.versions.forEach((version, index) => {
      const previous = index > 0 ? scheme.versions[index - 1] : undefined;
      if (previous === undefined) return;
      if (previous.effectiveTo === undefined || previous.effectiveTo >= version.effectiveFrom) {
        context.addIssue({
          code: "custom",
          path: ["versions", index, "effectiveFrom"],
          message:
            "Versions must be sorted and must not overlap (the previous version needs an earlier effectiveTo)",
        });
      }
    });
  }) satisfies z.ZodType<InsuranceScheme>;
