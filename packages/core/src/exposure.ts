// SPDX-License-Identifier: AGPL-3.0-only
import { type CurrencyCode } from "./currency";
import { convertMoney, isRateForPair, type ExchangeRate } from "./fx";
import { sumMoney, type Money } from "./money";
import { calculateNetWorth, type MissingFxRateError } from "./net-worth";
import { createRate, type Rate } from "./rate";
import { ok, type Result } from "./result";

/** The household's part of something it owns, or owes, on a date. */
export type ExposureHolding = {
  /** The institution (or its group) that owes the money; `undefined` for cash at home and the like. */
  readonly institutionKey: string | undefined;
  readonly value: Money;
  readonly isDebt: boolean;
  /** Among the first to absorb losses if the issuer fails. */
  readonly isSubordinated: boolean;
};

/** An amount in the base currency and what part of net worth it is. */
export type ExposureAmount = {
  readonly total: Money;
  /** A fraction; it can pass 1 when there are debts. `undefined` when net worth isn't positive. */
  readonly shareOfNetWorth: Rate | undefined;
};

export type InstitutionExposure = ExposureAmount & {
  readonly institutionKey: string;
  readonly subordinated: Money;
};

export type Exposure = {
  readonly netWorth: Money;
  /** Largest first. */
  readonly institutions: readonly InstitutionExposure[];
  readonly subordinated: ExposureAmount;
  readonly uncovered: ExposureAmount;
};

/**
 * How much of a household's net worth depends on each institution (ADR-0027 §4). Debts lower net worth, but
 * not what's at an institution. Every currency needs a rate to the base currency.
 */
export function calculateExposure(options: {
  readonly baseCurrency: CurrencyCode;
  readonly holdings: readonly ExposureHolding[];
  /** Uncovered amounts from the coverage evaluation, in any currency. */
  readonly uncovered: readonly Money[];
  readonly rates: readonly ExchangeRate[];
}): Result<Exposure, MissingFxRateError> {
  const { baseCurrency, holdings, uncovered, rates } = options;
  const calculated = calculateNetWorth({
    baseCurrency,
    rates,
    balances: [
      ...holdings.map(({ value, isDebt }) => ({ principal: value, isDebt })),
      // Counted as zero: it only checks that uncovered amounts can be converted too.
      ...uncovered.map(({ currency }) => ({ principal: sumMoney([], currency) })),
    ],
  });
  if (!calculated.ok) return calculated;
  const netWorth = calculated.value.total;

  const toBase = (money: Money): Money => {
    const rate = rates.find((candidate) => isRateForPair(candidate, money.currency, baseCurrency));
    const converted = rate === undefined ? undefined : convertMoney(money, { to: baseCurrency, rate });
    return converted?.ok === true ? converted.value : money;
  };
  const sumInBase = (amounts: readonly Money[]): Money => sumMoney(amounts.map(toBase), baseCurrency);
  const toExposureAmount = (total: Money): ExposureAmount => ({
    total,
    shareOfNetWorth: netWorth.amount.greaterThan(0)
      ? createRate(total.amount.dividedBy(netWorth.amount))
      : undefined,
  });

  const owned = holdings.filter(({ isDebt }) => !isDebt);
  const sumSubordinated = (items: readonly ExposureHolding[]): Money =>
    sumInBase(items.filter(({ isSubordinated }) => isSubordinated).map(({ value }) => value));
  const keys = new Set(
    owned.flatMap(({ institutionKey }) => (institutionKey === undefined ? [] : [institutionKey])),
  );
  const institutions = [...keys].map((institutionKey): InstitutionExposure => {
    const items = owned.filter((holding) => holding.institutionKey === institutionKey);
    return {
      institutionKey,
      ...toExposureAmount(sumInBase(items.map(({ value }) => value))),
      subordinated: sumSubordinated(items),
    };
  });
  return ok({
    netWorth,
    institutions: institutions.sort((a, b) => b.total.amount.comparedTo(a.total.amount)),
    subordinated: toExposureAmount(sumSubordinated(owned)),
    uncovered: toExposureAmount(sumInBase(uncovered)),
  });
}
