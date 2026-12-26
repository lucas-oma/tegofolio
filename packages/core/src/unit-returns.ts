// SPDX-License-Identifier: AGPL-3.0-only
import { type CurrencyCode } from "./currency";
import { type Decimal } from "./decimal";
import { type IsoDate } from "./iso-date";
import { addMoney, createMoney, multiplyMoney, negateMoney, subtractMoney, type Money } from "./money";
import { ok, type Result } from "./result";
import { calculateXirr, type DatedAmount } from "./returns";
import {
  calculateUnitHolding,
  type OpeningUnits,
  type UnitEntry,
  type UnitHolding,
  type UnitsNotHeldError,
} from "./unit-holding";

/** Money received or paid for holding units, without buying or selling any. */
export type UnitIncome = {
  readonly type: "dividend" | "fee";
  readonly date: IsoDate;
  readonly amount: Money;
};

export type UnitReturns = {
  readonly holding: UnitHolding;
  /** Units × price; `undefined` when there are units but no price. */
  readonly value: Money | undefined;
  /** Of the units still held; `undefined` without their value or cost. */
  readonly unrealizedGain: Money | undefined;
  /** Dividends minus fees. */
  readonly income: Money;
  /** Units still held, sales and income together; `undefined` when a part isn't known. */
  readonly totalGain: Money | undefined;
  /** Yearly, as a fraction; `undefined` when a part isn't known or there isn't enough time. */
  readonly xirr: Decimal | undefined;
};

const getSignedIncome = ({ type, amount }: UnitIncome): Money =>
  type === "fee" ? negateMoney(amount) : amount;

/**
 * The money its holder put in (negative) and received (positive) until `asOf`; `undefined` when what the
 * first units cost, or when they were bought, isn't known.
 */
export function listUnitFlows(options: {
  readonly currency: CurrencyCode;
  readonly opening: (OpeningUnits & { readonly date: IsoDate | undefined }) | undefined;
  readonly entries: readonly UnitEntry[];
  readonly income: readonly UnitIncome[];
  readonly asOf: IsoDate;
}): readonly DatedAmount[] | undefined {
  const { currency, opening, entries, income, asOf } = options;
  if (opening !== undefined && (opening.date === undefined || opening.cost === undefined)) return undefined;
  const flows: DatedAmount[] = [];
  if (opening?.date !== undefined && opening.cost !== undefined) {
    flows.push({ date: opening.date, amount: opening.cost.amount.negated() });
  }
  for (const entry of entries) {
    if (entry.type === "split" || entry.date > asOf) continue;
    const fee = entry.fee ?? createMoney("0", currency);
    const amount =
      entry.type === "buy" ? negateMoney(addMoney(entry.amount, fee)) : subtractMoney(entry.amount, fee);
    flows.push({ date: entry.date, amount: amount.amount });
  }
  for (const item of income) {
    if (item.date <= asOf) flows.push({ date: item.date, amount: getSignedIncome(item).amount });
  }
  return flows;
}

/** What a share, fund or coin has earned until `asOf`, in its own currency (ADR-0037 §2). Unrounded. */
export function calculateUnitReturns(options: {
  readonly currency: CurrencyCode;
  /** `date`: when the units were bought, if known. */
  readonly opening: (OpeningUnits & { readonly date: IsoDate | undefined }) | undefined;
  readonly entries: readonly UnitEntry[];
  readonly income: readonly UnitIncome[];
  /** Of one unit on `asOf`. */
  readonly price: Money | undefined;
  readonly asOf: IsoDate;
}): Result<UnitReturns, UnitsNotHeldError> {
  const { price, asOf } = options;
  const calculated = calculateUnitHolding(options);
  if (!calculated.ok) return calculated;
  const holding = calculated.value;
  const zero = createMoney("0", options.currency);
  const value = holding.quantity.isZero()
    ? zero
    : price === undefined
      ? undefined
      : multiplyMoney(price, holding.quantity);
  const unrealizedGain =
    value === undefined || holding.cost === undefined ? undefined : subtractMoney(value, holding.cost);

  const income = options.income
    .filter(({ date }) => date <= asOf)
    .reduce((sum, item) => addMoney(sum, getSignedIncome(item)), zero);
  const totalGain =
    unrealizedGain === undefined || holding.realizedGain === undefined
      ? undefined
      : addMoney(addMoney(unrealizedGain, holding.realizedGain), income);

  const flows = value === undefined ? undefined : listUnitFlows(options);
  let xirr: Decimal | undefined;
  if (flows !== undefined && value !== undefined) {
    const rate = calculateXirr([...flows, { date: asOf, amount: value.amount }]);
    xirr = rate.ok ? rate.value : undefined;
  }
  return ok({ holding, value, unrealizedGain, income, totalGain, xirr });
}
