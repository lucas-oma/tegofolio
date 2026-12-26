// SPDX-License-Identifier: AGPL-3.0-only
import {
  calculateBreakdown,
  Decimal,
  isIssuerObligation,
  isPhysicalAsset,
  multiplyMoney,
  ok,
  type Breakdown,
  type BreakdownItem,
  type CurrencyCode,
  type Result,
} from "@tego/core";

import { type AppError } from "../../server/domain-error-mapping";
import { type TenantContext } from "../../server/tenant-context";
import { type FxRateRepository } from "../fx/fx-rate-repository";
import { type HouseholdCoverage, type HouseholdHolding } from "../insurance-coverage/coverage-service";
import { listNetWorthItems, type NetWorthItem } from "../insurance-coverage/frozen-money";
import { getNetWorth } from "../net-worth/net-worth-service";
import { BREAKDOWN_KEYS, type BreakdownDimension, type CoveragePart } from "./breakdown-dimension";

/** How what a household owns is divided, with what the page needs to name each part. */
export type HouseholdBreakdown = Breakdown & {
  /** By institution id. */
  readonly institutionNames: ReadonlyMap<string, string>;
  /** Left out because their value isn't known. */
  readonly missingValues: readonly string[];
};

/**
 * Divides what the household owns (ADR-0037 §5), from its evaluated coverage and with the rates of its net
 * worth, so every division adds up to the same amounts as the home page.
 */
export async function getBreakdown(
  context: TenantContext,
  coverage: HouseholdCoverage,
  dimension: BreakdownDimension,
  dependencies: { readonly baseCurrency: CurrencyCode; readonly fxRates: FxRateRepository },
): Promise<Result<HouseholdBreakdown, AppError>> {
  const netWorth = await getNetWorth(context, coverage, dependencies);
  if (!netWorth.ok) return netWorth;
  const items = listNetWorthItems(coverage);
  const breakdown = calculateBreakdown({
    baseCurrency: dependencies.baseCurrency,
    rates: netWorth.value.ratesUsed,
    items:
      dimension === "coverage" ? divideByCoverage(coverage, items) : items.map(toItem(coverage, dimension)),
  });
  if (!breakdown.ok) return breakdown;
  return ok({
    ...breakdown.value,
    institutionNames: new Map(
      items.flatMap(({ holding, failed }): (readonly [string, string])[] => {
        if (failed !== undefined) return [[failed.institutionId, failed.name]];
        return holding?.issuer === undefined ? [] : [[holding.issuer.institutionId, holding.issuer.name]];
      }),
    ),
    missingValues: coverage.undetermined.flatMap(({ positionId, reason }) => {
      const name = coverage.positions.get(positionId)?.instrument.name;
      return reason === "missing_value" && name !== undefined ? [name] : [];
    }),
  });
}

const toItem =
  (coverage: HouseholdCoverage, dimension: Exclude<BreakdownDimension, "coverage">) =>
  (item: NetWorthItem): BreakdownItem => ({
    key: getKey(coverage, dimension, item),
    value: item.value,
    isDebt: item.isDebt,
  });

function getKey(
  coverage: HouseholdCoverage,
  dimension: Exclude<BreakdownDimension, "coverage">,
  { value, holding, failed }: NetWorthItem,
): string {
  switch (dimension) {
    case "type":
      return holding?.instrumentType ?? BREAKDOWN_KEYS.failed;
    case "currency":
      return value.currency;
    case "institution":
      if (holding?.instrumentType === "claim") return BREAKDOWN_KEYS.failed;
      return failed?.institutionId ?? holding?.issuer?.institutionId ?? BREAKDOWN_KEYS.noInstitution;
    case "country": {
      const institution =
        failed === undefined
          ? undefined
          : coverage.holdings.find(({ issuer }) => issuer?.institutionId === failed.institutionId)?.issuer;
      return (
        institution?.jurisdiction.toUpperCase() ??
        (holding === undefined ? undefined : findCountry(coverage, holding)) ??
        BREAKDOWN_KEYS.noCountry
      );
    }
  }
}

/**
 * The country the person chose, or the one of whoever owes the money. A share or fund kept at a broker isn't
 * from the broker's country, so without a choice or an issuer it has none.
 */
function findCountry(coverage: HouseholdCoverage, holding: HouseholdHolding): string | undefined {
  const { positionId, instrumentType, issuer } = holding;
  const instrument = coverage.positions.get(positionId)?.instrument;
  if (typeof instrument?.countryCode === "string") return instrument.countryCode;
  // Owed by the insurance or the liquidation of the institution whose account it's in.
  if (instrumentType === "claim") return holding.holder?.jurisdiction.toUpperCase();
  const isIssued = isIssuerObligation(instrumentType) || typeof instrument?.issuerInstitutionId === "string";
  return isIssued ? issuer?.jurisdiction.toUpperCase() : undefined;
}

/** Splits each product in the proportions its coverage was worked out in. */
function divideByCoverage(
  coverage: HouseholdCoverage,
  items: readonly NetWorthItem[],
): readonly BreakdownItem[] {
  const sharesByPosition = listCoverageShares(coverage);
  const undetermined = new Set(coverage.undetermined.map(({ positionId }) => positionId));
  return items.flatMap(({ value, isDebt, holding, failed }): BreakdownItem[] => {
    const whole = (key: CoveragePart): BreakdownItem[] => [{ key, value, isDebt }];
    if (failed !== undefined) return whole(failed.part === "insured" ? "covered" : "netted");
    if (isDebt || holding === undefined) return whole("not_applicable");
    const { positionId, instrumentType, issuer } = holding;
    if (instrumentType === "claim") return whole("claimed");
    if (isPhysicalAsset(instrumentType)) return whole("not_applicable");
    if (issuer === undefined) return whole("uncovered");
    const shares = sharesByPosition.get(positionId);
    if (undetermined.has(positionId) || shares === undefined || shares.total.isZero()) {
      return whole("unknown");
    }
    const part = (key: CoveragePart, amount: Decimal): BreakdownItem => ({
      key,
      value: multiplyMoney(value, amount.dividedBy(shares.total)),
      isDebt,
    });
    return [
      part("covered", shares.covered),
      part("own_covered", shares.ownCovered),
      part("netted", shares.netted),
      part("uncovered", shares.uncovered),
    ];
  });
}

type CoverageShares = {
  readonly total: Decimal;
  readonly covered: Decimal;
  readonly ownCovered: Decimal;
  readonly netted: Decimal;
  readonly uncovered: Decimal;
};

/** What the household's people have of each product, by what coverage does for it, in the scheme's currency. */
function listCoverageShares(coverage: HouseholdCoverage): ReadonlyMap<string, CoverageShares> {
  const shares = new Map<string, CoverageShares>();
  const units = coverage.institutions
    .filter(({ resolution }) => resolution === undefined)
    .flatMap((institution) => institution.units);
  for (const unit of units) {
    // The household's own coverage is known per person and institution, so each product gets its proportion.
    const ownFraction = unit.uncovered.amount.isZero()
      ? new Decimal(0)
      : unit.own.covered.amount.dividedBy(unit.uncovered.amount);
    for (const { positionId, covered, netted, uncovered } of unit.positions) {
      const ownCovered = uncovered.amount.times(ownFraction);
      const added = {
        covered: covered.amount,
        ownCovered,
        netted: netted.amount,
        uncovered: uncovered.amount.minus(ownCovered),
      };
      const before = shares.get(positionId);
      shares.set(positionId, {
        // The sum of the parts, so rounding inside the evaluation can't leave a remainder.
        total: Decimal.sum(before?.total ?? 0, added.covered, ownCovered, added.netted, added.uncovered),
        covered: added.covered.plus(before?.covered ?? 0),
        ownCovered: ownCovered.plus(before?.ownCovered ?? 0),
        netted: added.netted.plus(before?.netted ?? 0),
        uncovered: added.uncovered.plus(before?.uncovered ?? 0),
      });
    }
  }
  return shares;
}
