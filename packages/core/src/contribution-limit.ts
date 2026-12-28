// SPDX-License-Identifier: AGPL-3.0-only
import { Decimal } from "./decimal";
import { type SourceReference } from "./insurance-scheme";
import { type Money } from "./money";

/** More that can be put in at some ages. Each age has at most one. */
export type AgeExtra = {
  /** Ages reached by the end of the year, both included; no `toAge` is from then on. */
  readonly fromAge: number;
  readonly toAge?: number | undefined;
  readonly amount: Decimal;
};

/** The most a person can put in during a year, in all their accounts of `planTypes` together (ADR-0041 §6). */
export type ContributionLimit = {
  readonly id: string;
  readonly planTypes: readonly string[];
  readonly years: readonly {
    readonly year: number;
    readonly amount: Money;
    readonly ageExtras: readonly AgeExtra[];
    readonly source: SourceReference;
  }[];
};

export type ContributionRoom = {
  /** With what their age adds. */
  readonly limit: Decimal;
  readonly ageExtra: Decimal;
  /** The limit is higher at some ages, and theirs isn't known: the lowest one is used. */
  readonly isAgeNeeded: boolean;
  readonly contributed: Decimal;
  readonly left: Decimal;
  readonly excess: Decimal;
};

/** What a person can still put in for `year`. `undefined` when the limit of that year isn't known. */
export function calculateContributionRoom(options: {
  readonly limit: ContributionLimit;
  readonly year: number;
  readonly birthYear: number | undefined;
  /** What they put in for that year, in the limit's currency. */
  readonly contributions: readonly Decimal[];
}): ContributionRoom | undefined {
  const { limit, year, birthYear, contributions } = options;
  const rule = limit.years.find((entry) => entry.year === year);
  if (rule === undefined) return undefined;
  const age = birthYear === undefined ? undefined : year - birthYear;
  const extra = rule.ageExtras.find(
    ({ fromAge, toAge }) => age !== undefined && age >= fromAge && (toAge === undefined || age <= toAge),
  );
  const ageExtra = extra?.amount ?? new Decimal(0);
  const total = rule.amount.amount.plus(ageExtra);
  const contributed = contributions.reduce((sum, amount) => sum.plus(amount), new Decimal(0));
  return {
    limit: total,
    ageExtra,
    isAgeNeeded: age === undefined && rule.ageExtras.length > 0,
    contributed,
    left: Decimal.max(total.minus(contributed), 0),
    excess: Decimal.max(contributed.minus(total), 0),
  };
}
