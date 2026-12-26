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
  const { opening, price, asOf } = options;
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

  const signedIncome = options.income
    .filter(({ date }) => date <= asOf)
    .map(({ type, date, amount }) => ({ date, amount: type === "fee" ? negateMoney(amount) : amount }));
  const income = signedIncome.reduce((sum, { amount }) => addMoney(sum, amount), zero);
  const totalGain =
    unrealizedGain === undefined || holding.realizedGain === undefined
      ? undefined
      : addMoney(addMoney(unrealizedGain, holding.realizedGain), income);

  const isStartKnown = opening === undefined || (opening.date !== undefined && opening.cost !== undefined);
  let xirr: Decimal | undefined;
  if (isStartKnown && value !== undefined) {
    const flows: DatedAmount[] = [
      ...(opening?.date === undefined || opening.cost === undefined
        ? []
        : [{ date: opening.date, amount: opening.cost.amount.negated() }]),
      ...options.entries.flatMap((entry): DatedAmount[] => {
        if (entry.type === "split" || entry.date > asOf) return [];
        const fee = entry.fee ?? zero;
        const amount =
          entry.type === "buy"
            ? negateMoney(addMoney(entry.amount, fee)).amount
            : subtractMoney(entry.amount, fee).amount;
        return [{ date: entry.date, amount }];
      }),
      ...signedIncome.map(({ date, amount }) => ({ date, amount: amount.amount })),
      { date: asOf, amount: value.amount },
    ];
    const rate = calculateXirr(flows);
    xirr = rate.ok ? rate.value : undefined;
  }
  return ok({ holding, value, unrealizedGain, income, totalGain, xirr });
}
