// SPDX-License-Identifier: AGPL-3.0-only
import { type CurrencyCode } from "./currency";
import { Decimal } from "./decimal";
import { type DomainError } from "./domain-error";
import { type IsoDate } from "./iso-date";
import { addMoney, createMoney, multiplyMoney, subtractMoney, type Money } from "./money";
import { err, ok, type Result } from "./result";

/** Something that changes how many units of a share, fund or coin are held (ADR-0037 §2). */
export type UnitEntry =
  | {
      readonly type: "buy" | "sell";
      readonly date: IsoDate;
      /** Positive. */
      readonly quantity: Decimal;
      /** Price of all the units, before the fee. */
      readonly amount: Money;
      readonly fee?: Money | undefined;
    }
  | {
      readonly type: "split";
      readonly date: IsoDate;
      /** New units for each old one: 2 for a 2-for-1 split, 0.1 for a 1-for-10. */
      readonly ratio: Decimal;
    };

/** Units already held when the history starts. */
export type OpeningUnits = {
  readonly quantity: Decimal;
  /** What they cost in total, if it's known. */
  readonly cost: Money | undefined;
};

export type UnitHolding = {
  readonly quantity: Decimal;
  /** What the units still held cost, fees included; `undefined` when part of it isn't known. */
  readonly cost: Money | undefined;
  /** Per unit; `undefined` without units or without a known cost. */
  readonly averageCost: Money | undefined;
  /** What sales left over their average cost, fees taken out; `undefined` if one had no known cost. */
  readonly realizedGain: Money | undefined;
};

/** Returned when a sale is larger than what was held on its date. */
export type UnitsNotHeldError = DomainError<"units_not_held">;

const ORDER_WITHIN_DAY = { split: 0, buy: 1, sell: 2 } as const;

/**
 * Units held on `asOf` and what they cost, by average cost. Entries can come in any order: on the same day,
 * splits count first, then purchases, then sales. Amounts are unrounded; round only for display.
 */
export function calculateUnitHolding(options: {
  readonly currency: CurrencyCode;
  readonly opening: OpeningUnits | undefined;
  readonly entries: readonly UnitEntry[];
  readonly asOf: IsoDate;
}): Result<UnitHolding, UnitsNotHeldError> {
  const zero = createMoney("0", options.currency);
  let quantity = options.opening?.quantity ?? new Decimal(0);
  let cost = options.opening === undefined ? zero : options.opening.cost;
  let realizedGain: Money | undefined = zero;

  const entries = options.entries
    .filter(({ date }) => date <= options.asOf)
    .sort((a, b) => a.date.localeCompare(b.date) || ORDER_WITHIN_DAY[a.type] - ORDER_WITHIN_DAY[b.type]);
  for (const entry of entries) {
    if (entry.type === "split") {
      quantity = quantity.times(entry.ratio);
      continue;
    }
    const fee = entry.fee ?? zero;
    if (entry.type === "buy") {
      quantity = quantity.plus(entry.quantity);
      cost = cost === undefined ? undefined : addMoney(cost, addMoney(entry.amount, fee));
      continue;
    }
    if (entry.quantity.greaterThan(quantity)) {
      return err({ code: "units_not_held", details: { date: entry.date, held: quantity.toString() } });
    }
    const remaining = quantity.minus(entry.quantity);
    // Taking what's left from the total, instead of rounding both, keeps every cent of the cost.
    const remainingCost: Money | undefined =
      cost === undefined || remaining.isZero()
        ? undefined
        : multiplyMoney(cost, remaining.dividedBy(quantity));
    const costOfSold = cost === undefined ? undefined : subtractMoney(cost, remainingCost ?? zero);
    realizedGain =
      realizedGain === undefined || costOfSold === undefined
        ? undefined
        : addMoney(realizedGain, subtractMoney(subtractMoney(entry.amount, fee), costOfSold));
    quantity = remaining;
    // With nothing left, whatever wasn't known about the cost no longer matters.
    cost = remaining.isZero() ? zero : remainingCost;
  }

  return ok({
    quantity,
    cost,
    averageCost:
      cost === undefined || quantity.isZero()
        ? undefined
        : createMoney(cost.amount.dividedBy(quantity), options.currency),
    realizedGain,
  });
}

/** What one unit was worth on a date. */
export type DatedPrice = {
  readonly date: IsoDate;
  readonly price: Money;
  /** Typed by the person, so it wins over an automatic one of the same date. */
  readonly isManual: boolean;
};

/** The last price on or before `asOf`; `undefined` if there's none, never a guess. */
export function findPriceOn<P extends DatedPrice>(prices: readonly P[], asOf: IsoDate): P | undefined {
  let latest: P | undefined;
  for (const candidate of prices) {
    if (candidate.date > asOf) continue;
    const isNewer = latest === undefined || candidate.date > latest.date;
    if (isNewer || (candidate.date === latest?.date && candidate.isManual && !latest.isManual)) {
      latest = candidate;
    }
  }
  return latest;
}
