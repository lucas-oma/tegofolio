// SPDX-License-Identifier: AGPL-3.0-only
import { UNCOVERED_REASONS, UNDETERMINED_REASONS, type Money } from "@tego/core";
import { z } from "zod";

import { type HouseholdCoverage } from "./coverage-service";

const moneySchema = z.object({
  amount: z.string().describe("Decimal string, never a float"),
  currency: z.string().length(3),
});

const amountsShape = {
  total: moneySchema,
  covered: moneySchema,
  netted: moneySchema.describe("Used to pay off debts with the institution"),
  uncovered: moneySchema,
};

/** The household's coverage, as returned by the public API. covered + netted + uncovered = total. */
export const coverageResponseSchema = z.object({
  asOf: z.iso.date(),
  totals: z.array(z.object(amountsShape)).describe("One entry per scheme currency"),
  institutions: z.array(
    z.object({
      institutionKey: z.string(),
      name: z.string(),
      schemeId: z.string(),
      isMember: z.boolean().describe("false when no scheme covers the institution"),
      units: z.array(
        z.object({
          householdMemberId: z.uuid().nullable().describe("null for a joint account covered as a whole"),
          accountId: z.uuid().nullable(),
          ownershipCategory: z.string().nullable(),
          cap: moneySchema.nullable().describe("null when coverage has no cap"),
          ...amountsShape,
          uncoveredByReason: z.array(z.object({ reason: z.enum(UNCOVERED_REASONS), amount: moneySchema })),
          positions: z.array(z.object({ positionId: z.uuid(), ...amountsShape })),
          isNettingOrderAssumed: z.boolean(),
          isComplete: z.boolean().describe("false when some of the person's money is undetermined"),
        }),
      ),
    }),
  ),
  undetermined: z.array(
    z.object({
      positionId: z.uuid(),
      reason: z.enum([
        ...UNDETERMINED_REASONS,
        "missing_value",
        "missing_scheme_version",
        "missing_parameter_value",
      ]),
    }),
  ),
  outsideInstitutions: z.array(moneySchema),
  schemes: z.array(
    z.object({
      schemeId: z.string(),
      effectiveFrom: z.iso.date(),
      rulesHash: z.string(),
      activeOverrideIds: z.array(z.string()),
      unverifiedRules: z.array(z.string()).describe("Rules whose source isn't confirmed yet"),
    }),
  ),
  rates: z.array(
    z.object({
      base: z.string(),
      quote: z.string(),
      rate: z.string(),
      rateDate: z.iso.date(),
      source: z.string(),
    }),
  ),
});
export type CoverageResponse = z.infer<typeof coverageResponseSchema>;

const toMoney = ({ amount, currency }: Money) => ({ amount: amount.toFixed(), currency });

type Amounts = Readonly<Record<"total" | "covered" | "netted" | "uncovered", Money>>;
const toAmounts = ({ total, covered, netted, uncovered }: Amounts) => ({
  total: toMoney(total),
  covered: toMoney(covered),
  netted: toMoney(netted),
  uncovered: toMoney(uncovered),
});

/** The rules of a version whose source still has an open question. */
export function listUnverifiedRules(sources: HouseholdCoverage["schemes"][number]["version"]["sources"]) {
  return Object.entries(sources).flatMap(([rule, source]) => (source.todoVerify === undefined ? [] : [rule]));
}

export function toCoverageResponse(coverage: HouseholdCoverage): CoverageResponse {
  return {
    asOf: coverage.asOf,
    totals: coverage.totals.map(toAmounts),
    institutions: coverage.institutions.map(({ institutionKey, name, schemeId, isMember, units }) => ({
      institutionKey,
      name,
      schemeId,
      isMember,
      units: units.map((unit) => ({
        householdMemberId: unit.ownerId,
        accountId: unit.accountId,
        ownershipCategory: unit.ownershipCategory,
        cap: unit.cap.type === "limited" ? toMoney(unit.cap.amount) : null,
        ...toAmounts(unit),
        uncoveredByReason: unit.uncoveredByReason.map(({ reason, amount }) => ({
          reason,
          amount: toMoney(amount),
        })),
        positions: unit.positions.map((position) => ({
          positionId: position.positionId,
          ...toAmounts(position),
        })),
        isNettingOrderAssumed: unit.isNettingOrderAssumed,
        isComplete: unit.isComplete,
      })),
    })),
    undetermined: [...coverage.undetermined],
    outsideInstitutions: coverage.outsideInstitutions.map(toMoney),
    schemes: coverage.schemes.map(({ scheme, version, activeOverrideIds, rulesHash }) => ({
      schemeId: scheme.id,
      effectiveFrom: version.effectiveFrom,
      rulesHash,
      activeOverrideIds: [...activeOverrideIds],
      unverifiedRules: listUnverifiedRules(version.sources),
    })),
    rates: coverage.rates.map(({ base, quote, rate, rateDate, source }) => ({
      base,
      quote,
      rate,
      rateDate,
      source,
    })),
  };
}
