// SPDX-License-Identifier: AGPL-3.0-only
import { isZeroMoney, sumMoney, type Money } from "@tego/core";

import { groupBy } from "../../server/group-by";
import { type InstitutionResolution } from "../resolutions/resolution-repository";
import { type HouseholdCoverage, type HouseholdHolding, type InstitutionCoverage } from "./coverage-service";

/** The household's money at a failed institution, until it's settled (ADR-0028 §3). */
export type FrozenInstitution = {
  readonly name: string;
  readonly resolution: InstitutionResolution;
  /**
   * `false` when the split can't be worked out yet (e.g. a missing exchange rate). Net worth then keeps the
   * full value, and the amounts below are empty.
   */
  readonly isComplete: boolean;
  /** One amount per currency: what the insurance is estimated to pay. */
  readonly insured: readonly Money[];
  /** Pays off the household's debts there. */
  readonly netted: readonly Money[];
  /** Left to claim, counted as zero until the household estimates what it will recover. */
  readonly toClaim: readonly Money[];
  readonly positionIds: readonly string[];
  /** The evaluations behind the split, one per scheme. */
  readonly evaluations: readonly InstitutionCoverage[];
  /** Issued by it but kept elsewhere (e.g. its bonds at a broker): nobody insures them. */
  readonly elsewhere: readonly HouseholdHolding[];
};

/** What the household has at each failed institution, by name. */
export function listFrozenInstitutions(coverage: HouseholdCoverage): readonly FrozenInstitution[] {
  const undetermined = new Set(coverage.undetermined.map(({ positionId }) => positionId));
  const byEvent = groupBy([...coverage.frozen], ([, { eventId }]) => eventId);
  return [...byEvent.values()]
    .flatMap((entries): FrozenInstitution[] => {
      const [first] = entries;
      if (first === undefined) return [];
      const [, resolution] = first;
      const positionIds = entries.map(([positionId]) => positionId);
      const holdings = coverage.holdings.filter(({ positionId }) => positionIds.includes(positionId));
      const base = {
        name: holdings.find(({ issuer }) => issuer !== undefined)?.issuer?.name ?? "",
        resolution,
        positionIds,
        evaluations: [],
        elsewhere: [],
      };
      if (positionIds.some((positionId) => undetermined.has(positionId))) {
        return [{ ...base, isComplete: false, insured: [], netted: [], toClaim: [] }];
      }
      const evaluations = coverage.institutions.filter(
        (entry) => entry.resolution?.eventId === resolution.eventId,
      );
      const units = evaluations.flatMap((entry) => entry.units);
      const evaluated = new Set(
        units.flatMap(({ positions }) => positions.map(({ positionId }) => positionId)),
      );
      const elsewhere = holdings.filter(
        ({ positionId, instrumentType }) => instrumentType !== "liability" && !evaluated.has(positionId),
      );
      return [
        {
          ...base,
          isComplete: true,
          evaluations,
          elsewhere,
          insured: sumPerCurrency(units.map(({ covered }) => covered)),
          netted: sumPerCurrency(units.map(({ netted }) => netted)),
          toClaim: sumPerCurrency([
            ...units.map(({ uncovered }) => uncovered),
            ...elsewhere.map(({ value }) => value),
          ]),
        },
      ];
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Something that counts in net worth: a holding, or what a failed institution's money became. */
export type NetWorthItem = {
  readonly value: Money;
  readonly isDebt: boolean;
  /** `undefined` for money that no longer depends on a failed institution. */
  readonly holding: HouseholdHolding | undefined;
  /** Set for what a failed institution's money became. */
  readonly failed?: {
    readonly institutionId: string;
    readonly name: string;
    /** Paid by the insurance, or used to pay off the debts there. */
    readonly part: "insured" | "netted";
  };
};

/**
 * What counts in net worth: every holding at its value, except that money at a failed institution counts only
 * for what the insurance is estimated to pay, plus the debts it pays off there.
 */
export function listNetWorthItems(coverage: HouseholdCoverage): readonly NetWorthItem[] {
  const settled = listFrozenInstitutions(coverage).filter(({ isComplete }) => isComplete);
  const replaced = new Set(settled.flatMap(({ positionIds }) => positionIds));
  return [
    ...coverage.holdings.flatMap((holding): NetWorthItem[] => {
      const isDebt = holding.instrumentType === "liability";
      return isDebt || !replaced.has(holding.positionId) ? [{ value: holding.value, isDebt, holding }] : [];
    }),
    ...settled.flatMap(({ insured, netted, name, resolution: { institutionId } }) => {
      const toItem =
        (part: "insured" | "netted") =>
        (value: Money): NetWorthItem => ({
          value,
          isDebt: false,
          holding: undefined,
          failed: { institutionId, name, part },
        });
      return [...insured.map(toItem("insured")), ...netted.map(toItem("netted"))];
    }),
  ];
}

const sumPerCurrency = (amounts: readonly Money[]): readonly Money[] =>
  [...groupBy(amounts, ({ currency }) => currency)]
    .map(([currency, group]) => sumMoney(group, currency))
    .filter((amount) => !isZeroMoney(amount));
