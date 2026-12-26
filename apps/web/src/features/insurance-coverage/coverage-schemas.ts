// SPDX-License-Identifier: AGPL-3.0-only
import {
  PAYOUT_CURRENCY_RULES,
  PAYOUT_ORDERINGS,
  RESOLUTION_MECHANISMS,
  UNCOVERED_REASONS,
  sumMoney,
  UNDETERMINED_REASONS,
  type Money,
} from "@tego/core";
import { z } from "zod";

import { type HouseholdCoverage, type HouseholdHolding, type OwnCovered } from "./coverage-service";
import { type FailureSimulation } from "./failure-service";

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

const ownCoveredSchema = z
  .object({
    covered: moneySchema,
    uncovered: moneySchema.describe("Covered by neither"),
    lines: z.array(z.object({ ownCoverageId: z.uuid(), name: z.string(), amount: moneySchema })),
  })
  .describe("What coverage the household defined itself takes of the uncovered amount. Not official");

/** The household's coverage, as returned by the public API. covered + netted + uncovered = total. */
export const coverageResponseSchema = z.object({
  asOf: z.iso.date(),
  totals: z
    .array(
      z.object({
        ...amountsShape,
        ownCovered: moneySchema.describe("The part of `uncovered` the household's own coverage takes"),
      }),
    )
    .describe("One entry per scheme currency"),
  institutions: z.array(
    z.object({
      institutionKey: z.string(),
      name: z.string(),
      schemeId: z.string(),
      isMember: z.boolean().describe("false when no scheme covers the institution"),
      resolution: z
        .object({ resolutionDate: z.iso.date(), isOfficial: z.boolean() })
        .nullable()
        .describe("Set when the institution failed; the amounts are those of that date"),
      units: z.array(
        z.object({
          householdMemberId: z.uuid().nullable().describe("null for a joint account covered as a whole"),
          accountId: z.uuid().nullable(),
          ownershipCategory: z.string().nullable(),
          cap: moneySchema.nullable().describe("null when coverage has no cap"),
          ...amountsShape,
          own: ownCoveredSchema,
          uncoveredByReason: z.array(z.object({ reason: z.enum(UNCOVERED_REASONS), amount: moneySchema })),
          positions: z.array(z.object({ positionId: z.uuid(), ...amountsShape })),
          isNettingOrderAssumed: z.boolean(),
          ifOnlyOverdueNetted: z
            .object(amountsShape)
            .nullable()
            .describe("The worse result if only overdue debts are deducted, while the rule is unconfirmed"),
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
  ownOnly: z
    .array(
      z.object({
        institutionKey: z.string(),
        name: z.string(),
        total: moneySchema,
        own: ownCoveredSchema,
      }),
    )
    .describe("Money whose official coverage is unknown but the household's own coverage reaches"),
  ownUndeterminedPositionIds: z
    .array(z.uuid())
    .describe("Own coverage couldn't be applied to these, e.g. without an exchange rate"),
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

const toOwnCovered = ({ covered, uncovered, lines }: OwnCovered) => ({
  covered: toMoney(covered),
  uncovered: toMoney(uncovered),
  lines: lines.map(({ ownCoverageId, name, amount }) => ({ ownCoverageId, name, amount: toMoney(amount) })),
});

/** The rules of a version whose source still has an open question. */
export function listUnverifiedRules(sources: HouseholdCoverage["schemes"][number]["version"]["sources"]) {
  return Object.entries(sources).flatMap(([rule, source]) => (source.todoVerify === undefined ? [] : [rule]));
}

export function toCoverageResponse(coverage: HouseholdCoverage): CoverageResponse {
  return {
    asOf: coverage.asOf,
    totals: coverage.totals.map((totals) => ({
      ...toAmounts(totals),
      ownCovered: toMoney(totals.ownCovered),
    })),
    institutions: coverage.institutions.map(
      ({ institutionKey, name, schemeId, isMember, resolution, units }) => ({
        institutionKey,
        name,
        schemeId,
        isMember,
        resolution:
          resolution === undefined
            ? null
            : { resolutionDate: resolution.resolutionDate, isOfficial: resolution.isOfficial },
        units: units.map((unit) => ({
          householdMemberId: unit.ownerId,
          accountId: unit.accountId,
          ownershipCategory: unit.ownershipCategory,
          cap: unit.cap.type === "limited" ? toMoney(unit.cap.amount) : null,
          ...toAmounts(unit),
          own: toOwnCovered(unit.own),
          uncoveredByReason: unit.uncoveredByReason.map(({ reason, amount }) => ({
            reason,
            amount: toMoney(amount),
          })),
          positions: unit.positions.map((position) => ({
            positionId: position.positionId,
            ...toAmounts(position),
          })),
          isNettingOrderAssumed: unit.isNettingOrderAssumed,
          ifOnlyOverdueNetted:
            unit.ifOnlyOverdueNetted === undefined ? null : toAmounts(unit.ifOnlyOverdueNetted),
          isComplete: unit.isComplete,
        })),
      }),
    ),
    undetermined: [...coverage.undetermined],
    ownOnly: coverage.ownOnly.map(({ institutionKey, name, total, own }) => ({
      institutionKey,
      name,
      total: toMoney(total),
      own: toOwnCovered(own),
    })),
    ownUndeterminedPositionIds: [...coverage.ownUndetermined],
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

const holdingSchema = z.object({ positionId: z.uuid(), value: moneySchema });

/** What the household would get back if an institution failed today, as returned by the public API. */
export const failureSimulationResponseSchema = z.object({
  institutionKey: z.string(),
  name: z.string(),
  resolutionDate: z.iso.date(),
  outcomes: z.array(
    z.object({
      schemeId: z.string().nullable().describe("null when no scheme covers the institution"),
      insured: moneySchema,
      netted: moneySchema,
      claim: moneySchema.describe("Left to claim in the liquidation, with no date and no guarantee"),
      ownCovered: moneySchema.describe("The part of `claim` the household's own coverage says it covers"),
      insurance: z
        .object({
          deadline: z.iso.date().nullable().describe("null when the scheme sets no deadline"),
          extendedDeadline: z.iso.date().nullable(),
          currency: z.enum(PAYOUT_CURRENCY_RULES),
          ordering: z.enum(PAYOUT_ORDERINGS).nullable(),
          mechanisms: z.array(z.enum(RESOLUTION_MECHANISMS)),
        })
        .nullable()
        .describe("null when the insurance would pay nothing"),
    }),
  ),
  heldElsewhere: z.array(holdingSchema).describe("Issued by the institution but held at another one"),
  debts: z.array(holdingSchema),
  undeterminedPositionIds: z.array(z.uuid()).describe("Not included in the amounts"),
  secondaryMarketPositionIds: z.array(z.uuid()).describe("Their payout can take longer"),
});
export type FailureSimulationResponse = z.infer<typeof failureSimulationResponseSchema>;

export function toFailureSimulationResponse(simulation: FailureSimulation): FailureSimulationResponse {
  const toHolding = ({ positionId, value }: HouseholdHolding) => ({ positionId, value: toMoney(value) });
  return {
    institutionKey: simulation.institutionKey,
    name: simulation.name,
    resolutionDate: simulation.resolutionDate,
    outcomes: simulation.outcomes.map(({ applied, insured, netted, claim, insurance, coverage }) => ({
      schemeId: applied?.scheme.id ?? null,
      insured: toMoney(insured),
      netted: toMoney(netted),
      claim: toMoney(claim),
      ownCovered: toMoney(
        sumMoney(
          coverage.units.map(({ own }) => own.covered),
          claim.currency,
        ),
      ),
      insurance:
        insurance === undefined
          ? null
          : {
              deadline: insurance.deadline ?? null,
              extendedDeadline: insurance.extendedDeadline ?? null,
              currency: insurance.currency,
              ordering: insurance.ordering ?? null,
              mechanisms: [...insurance.mechanisms],
            },
    })),
    heldElsewhere: simulation.heldElsewhere.map(toHolding),
    debts: simulation.debts.map(toHolding),
    undeterminedPositionIds: simulation.undetermined.map(({ positionId }) => positionId),
    secondaryMarketPositionIds: simulation.secondaryMarket.map(({ positionId }) => positionId),
  };
}
