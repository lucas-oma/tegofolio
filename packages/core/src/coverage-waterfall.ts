// SPDX-License-Identifier: AGPL-3.0-only
import { type UncoveredReason } from "./coverage-types";
import { Decimal } from "./decimal";
import { type InstrumentType } from "./instrument-type";
import { type CoinsuranceRule } from "./insurance-scheme";

/*
 * The arithmetic of one coverage unit, in unrounded amounts of a single currency: net debts, then apply
 * sub-caps, co-insurance and the cap (ADR-0027 §1).
 */

/** One position's eligible share. */
export type EligibleItem = {
  readonly positionId: string;
  readonly instrumentType: InstrumentType;
  readonly eligible: Decimal;
  /** Covered in full by its purpose or an override: outside every cap. */
  readonly isFullyCovered: boolean;
};

export type UnitLimits = {
  /** `undefined` when unlimited. */
  readonly cap: Decimal | undefined;
  readonly coinsurance: CoinsuranceRule | undefined;
  readonly subCaps: readonly { readonly instrumentTypes: readonly InstrumentType[]; readonly cap: Decimal }[];
};

export type ItemOutcome = {
  readonly item: EligibleItem;
  readonly covered: Decimal;
  readonly netted: Decimal;
  readonly uncovered: ReadonlyMap<UncoveredReason, Decimal>;
};

/** Which deposits a debt reduces first, when the scheme's source doesn't say. */
export type NettingOrder = "lowest_coverage" | "highest_coverage";

type WorkingItem = {
  readonly item: EligibleItem;
  covered: Decimal;
  netted: Decimal;
  readonly uncovered: Map<UncoveredReason, Decimal>;
};

const ZERO = new Decimal(0);
const sumCovered = (items: readonly WorkingItem[]): Decimal =>
  items.reduce((sum, { covered }) => sum.plus(covered), ZERO);

/** Scales the items' covered amounts down to `target` in total, recording the rest under `reason`. */
function reduceTo(items: readonly WorkingItem[], target: Decimal, reason: UncoveredReason): void {
  const current = sumCovered(items);
  if (current.lessThanOrEqualTo(target)) return;
  for (const working of items) {
    const next = working.covered.times(target).dividedBy(current);
    const previous = working.uncovered.get(reason) ?? ZERO;
    working.uncovered.set(reason, previous.plus(working.covered.minus(next)));
    working.covered = next;
  }
}

/**
 * Groups items by how much coverage a debt would cost them: fully covered deposits lose the most, then
 * ordinary ones, then those already above a sub-cap (the smallest excess first).
 */
function groupByNettingCost(
  items: readonly WorkingItem[],
  subCaps: UnitLimits["subCaps"],
): readonly (readonly WorkingItem[])[] {
  const full = items.filter(({ item }) => item.isFullyCovered);
  const ordinary = items.filter(({ item }) => !item.isFullyCovered);
  const isSubCapped = ({ item }: WorkingItem): boolean =>
    subCaps.some(({ instrumentTypes }) => instrumentTypes.includes(item.instrumentType));
  const subCapped = subCaps
    .map(({ instrumentTypes, cap }) => {
      const members = ordinary.filter(({ item }) => instrumentTypes.includes(item.instrumentType));
      return { members, excess: Decimal.max(sumCovered(members).minus(cap), 0) };
    })
    .sort((a, b) => a.excess.comparedTo(b.excess));
  return [full, ordinary.filter((item) => !isSubCapped(item)), ...subCapped.map(({ members }) => members)];
}

function netDebt(groups: readonly (readonly WorkingItem[])[], debt: Decimal): void {
  let remaining = debt;
  for (const group of groups) {
    const available = sumCovered(group);
    if (available.isZero()) continue;
    const used = Decimal.min(available, remaining);
    for (const working of group) {
      const netted = working.covered.times(used).dividedBy(available);
      working.netted = working.netted.plus(netted);
      working.covered = Decimal.max(working.covered.minus(netted), 0);
    }
    remaining = remaining.minus(used);
  }
}

/** Runs the unit's rules in order and returns what happened to each item. */
export function applyCoverageLimits(options: {
  readonly items: readonly EligibleItem[];
  readonly debt: Decimal;
  readonly limits: UnitLimits;
  readonly nettingOrder: NettingOrder;
}): readonly ItemOutcome[] {
  const { limits, nettingOrder } = options;
  const items: WorkingItem[] = options.items.map((item) => ({
    item,
    covered: item.eligible,
    netted: ZERO,
    uncovered: new Map(),
  }));

  const groups = groupByNettingCost(items, limits.subCaps);
  netDebt(nettingOrder === "lowest_coverage" ? groups : [...groups].reverse(), options.debt);

  const ordinary = items.filter(({ item }) => !item.isFullyCovered);
  for (const { instrumentTypes, cap } of limits.subCaps) {
    reduceTo(
      ordinary.filter(({ item }) => instrumentTypes.includes(item.instrumentType)),
      cap,
      "over_sub_cap",
    );
  }
  const { coinsurance, cap } = limits;
  const applyCoinsurance = (): void => {
    if (coinsurance === undefined) return;
    reduceTo(ordinary, sumCovered(ordinary).times(coinsurance.ratio), "coinsurance");
  };
  if (coinsurance?.appliesTo === "eligible_balance") applyCoinsurance();
  if (cap !== undefined) reduceTo(ordinary, cap, "over_cap");
  if (coinsurance?.appliesTo === "capped_amount") applyCoinsurance();
  return items;
}

/** Limits the ordinary (not fully covered) part of `outcomes` to `target` in total. */
export function limitOrdinaryCoverage(
  outcomes: readonly ItemOutcome[],
  target: Decimal,
): readonly ItemOutcome[] {
  const items: WorkingItem[] = outcomes.map((outcome) => ({
    ...outcome,
    uncovered: new Map(outcome.uncovered),
  }));
  reduceTo(
    items.filter(({ item }) => !item.isFullyCovered),
    target,
    "over_global_limit",
  );
  return items;
}
