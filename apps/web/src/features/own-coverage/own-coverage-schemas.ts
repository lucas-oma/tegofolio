// SPDX-License-Identifier: AGPL-3.0-only
import { INSTRUMENT_TYPES, isCurrencyCode, type CurrencyCode, type InstrumentType } from "@tego/core";
import { z } from "zod";

/** Products a household's own coverage can reach: money someone else owes or keeps, not debts or claims. */
export const OWN_COVERAGE_INSTRUMENT_TYPES = INSTRUMENT_TYPES.filter(
  (type): type is Exclude<InstrumentType, "liability" | "claim" | "real_estate" | "valuable"> =>
    !["liability", "claim", "real_estate", "valuable"].includes(type),
);

export const DEFAULT_OWN_COVERAGE_INSTRUMENT_TYPES: readonly InstrumentType[] = [
  "savings_account",
  "checking_account",
  "time_deposit",
];

export const OWN_COVERAGE_SCOPES = ["per_person_per_institution", "per_account"] as const;

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const text = (length: number) => z.string().trim().min(1).max(length);

/** What a household says about its own coverage (ADR-0030 §2). */
export const ownCoverageInputSchema = z
  .object({
    name: text(120),
    /** Who guarantees it: someone by name or an institution, not both. */
    guarantorName: text(120).optional(),
    guarantorInstitutionId: z.uuid().optional(),
    currency: z.string().refine((value): value is CurrencyCode => isCurrencyCode(value)),
    /** `null` when it has no limit. It must be said, never assumed. */
    limit: z
      .string()
      .regex(/^(?=.*[1-9])\d{1,18}(\.\d{1,10})?$/)
      .nullable(),
    coveredPercent: z
      .string()
      .regex(/^\d{1,3}(\.\d{1,4})?$/)
      .refine((value) => Number(value) > 0 && Number(value) <= 100),
    scope: z.enum(OWN_COVERAGE_SCOPES),
    coversInterest: z.boolean(),
    instrumentTypes: z.array(z.enum(OWN_COVERAGE_INSTRUMENT_TYPES)).min(1),
    effectiveFrom: isoDate,
    effectiveTo: isoDate.optional(),
    institutionIds: z.array(z.uuid()).max(200),
    accountIds: z.array(z.uuid()).max(200),
    /** Where it's written, as typed. */
    note: text(500).optional(),
  })
  .refine(({ institutionIds, accountIds }) => institutionIds.length + accountIds.length > 0)
  .refine(
    ({ guarantorName, guarantorInstitutionId }) =>
      guarantorName === undefined || guarantorInstitutionId === undefined,
  );
export type OwnCoverageInput = z.infer<typeof ownCoverageInputSchema>;

export const ownCoverageIdSchema = z.object({ ownCoverageId: z.uuid() });
export const endOwnCoverageInputSchema = ownCoverageIdSchema.extend({ effectiveTo: isoDate });

/** Where a household's own coverage can apply, and who can guarantee it. */
export type OwnCoverageOptions = {
  readonly institutions: readonly { readonly institutionId: string; readonly name: string }[];
  readonly accounts: readonly {
    readonly accountId: string;
    readonly name: string;
    readonly institutionName: string;
  }[];
};
