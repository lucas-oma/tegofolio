// SPDX-License-Identifier: AGPL-3.0-only
import {
  type CoverageInstitution,
  type CoverageOwner,
  type CoveragePosition,
  type UncoveredReason,
  type UndeterminedReason,
} from "./coverage-types";
import { type CurrencyCode } from "./currency";
import { Decimal } from "./decimal";
import { convertMoney, isRateForPair, type ExchangeRate } from "./fx";
import { type SchemeVersion } from "./insurance-scheme";
import { createMoney, type Money } from "./money";
import { err, ok, type Result } from "./result";
import { isSchemeMember } from "./scheme-rules";

/*
 * Who a position (or debt) belongs to for coverage purposes: which scope units it falls in, what part of
 * it counts, and why the rest doesn't (ADR-0027 §1, steps 2 to 5).
 */

/** Identifies the scope unit a cap applies to. */
export type UnitKey = {
  readonly ownerId: string | null;
  readonly institutionKey: string;
  readonly ownershipCategory: string | null;
  readonly accountId: string | null;
};

export type UnitShare = { readonly key: UnitKey; readonly fraction: Decimal };

/** Text form of a key, for maps and ordering. */
export function toUnitKeyText(key: UnitKey): string {
  return JSON.stringify([
    key.ownerId ?? "",
    key.institutionKey,
    key.ownershipCategory ?? "",
    key.accountId ?? "",
  ]);
}

export function getInstitutionKey(version: SchemeVersion, institution: CoverageInstitution): string {
  return version.scope === "per_person_per_group"
    ? (institution.groupKey ?? institution.institutionId)
    : institution.institutionId;
}

/** Splits an account among its owners the way the scheme says, not the way the household does. */
export function splitAmongOwners(
  version: SchemeVersion,
  holding: {
    readonly accountId: string;
    readonly institution: CoverageInstitution;
    readonly owners: readonly CoverageOwner[];
    readonly ownershipCategory?: string | undefined;
  },
  options: { readonly requiresCategory: boolean },
): Result<readonly UnitShare[], UndeterminedReason> {
  const { owners } = holding;
  const [firstOwner] = owners;
  if (firstOwner === undefined) return err("missing_owner");

  let ownershipCategory: string | null = null;
  if (version.scope === "per_person_per_ownership_category" && options.requiresCategory) {
    const category = version.ownershipCategories?.find(({ id }) => id === holding.ownershipCategory);
    if (category === undefined) return err("missing_ownership_category");
    ownershipCategory = category.id;
  }

  const base = { institutionKey: getInstitutionKey(version, holding.institution), ownershipCategory };
  const whole = new Decimal(1);
  const isJoint = owners.length > 1;
  const { method } = version.jointAccounts;
  if (version.scope === "per_account" || (isJoint && method === "per_account")) {
    const ownerId = isJoint ? null : firstOwner.ownerId;
    return ok([{ key: { ...base, ownerId, accountId: holding.accountId }, fraction: whole }]);
  }

  const toShare = (ownerId: string, fraction: Decimal): UnitShare => ({
    key: { ...base, ownerId, accountId: null },
    fraction,
  });
  if (!isJoint || method === "first_holder") return ok([toShare(firstOwner.ownerId, whole)]);
  if (method === "pro_rata_by_ownership") {
    const shares: UnitShare[] = [];
    for (const { ownerId, shareFraction } of owners) {
      if (shareFraction === undefined) return err("missing_ownership_share");
      shares.push(toShare(ownerId, shareFraction));
    }
    return ok(shares);
  }
  return ok(owners.map(({ ownerId }) => toShare(ownerId, whole.dividedBy(owners.length))));
}

/** Converts to the evaluation currency, noting the rate used. It never guesses a missing one. */
export function convertForCoverage(
  money: Money,
  options: {
    readonly to: CurrencyCode;
    readonly rates: readonly ExchangeRate[];
    readonly ratesUsed: Set<ExchangeRate>;
  },
): Result<Decimal, "missing_fx_rate"> {
  const { to, rates, ratesUsed } = options;
  if (money.currency === to) return ok(money.amount);
  const rate = rates.find((candidate) => isRateForPair(candidate, money.currency, to));
  const converted = rate === undefined ? undefined : convertMoney(money, { to, rate });
  if (rate === undefined || !converted?.ok) return err("missing_fx_rate");
  ratesUsed.add(rate);
  return ok(converted.value.amount);
}

/** Why the whole position is outside the scheme, if it is. A type in neither list isn't covered. */
export function findIneligibility(
  version: SchemeVersion,
  position: CoveragePosition,
): UncoveredReason | undefined {
  if (!isSchemeMember(version, position.institution)) return "institution_not_member";
  if (!version.coveredInstrumentTypes.includes(position.instrumentType)) return "instrument_type_not_covered";
  return undefined;
}

/** The part of a position's value that counts toward coverage, and the accrued interest that doesn't. */
export function getCoveredBase(
  version: SchemeVersion,
  position: CoveragePosition,
): Result<{ readonly base: Money; readonly accruedOutsideBase: Money }, "missing_market_value"> {
  const { principal } = position;
  const zero = createMoney("0", principal.currency);
  const accrued = position.accruedInterest ?? zero;
  switch (version.coveredBase) {
    case "principal_plus_accrued":
      return ok({
        base: createMoney(principal.amount.plus(accrued.amount), principal.currency),
        accruedOutsideBase: zero,
      });
    case "principal_only":
      return ok({ base: principal, accruedOutsideBase: accrued });
    case "market_value":
      return position.marketValue === undefined
        ? err("missing_market_value")
        : ok({ base: position.marketValue, accruedOutsideBase: zero });
  }
}
