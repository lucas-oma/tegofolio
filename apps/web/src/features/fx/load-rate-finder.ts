// SPDX-License-Identifier: AGPL-3.0-only
import {
  addDays,
  createExchangeRate,
  parseCurrencyCode,
  type CurrencyCode,
  type ExchangeRate,
  type IsoDate,
  type RateFinder,
  type TenantId,
} from "@tego/core";

import { type FxRateRepository } from "./fx-rate-repository";

/** An older rate would turn into a gain or a loss that never happened. */
const MAX_RATE_AGE_DAYS = 31;

/**
 * Loads a period's rates into `to`, and finds the one of each date: that day's, or the last one before it if
 * it's at most a month older.
 */
export async function loadRateFinder(
  fxRates: FxRateRepository,
  tenantId: TenantId,
  options: {
    readonly to: CurrencyCode;
    readonly currencies: readonly CurrencyCode[];
    readonly from: IsoDate;
    readonly until: IsoDate;
  },
): Promise<RateFinder> {
  const { to, currencies, from, until } = options;
  const ratesByCurrency = new Map<CurrencyCode, { readonly date: string; readonly rate: ExchangeRate }[]>();
  for (const currency of new Set(currencies)) {
    if (currency === to) continue;
    const period = { from: addDays(from, -MAX_RATE_AGE_DAYS), to: until };
    const rows = await fxRates.listRates(tenantId, currency, to, period);
    ratesByCurrency.set(
      currency,
      rows.flatMap(({ base, quote, rateDate, rate }) => {
        const [parsedBase, parsedQuote] = [parseCurrencyCode(base), parseCurrencyCode(quote)];
        return parsedBase.ok && parsedQuote.ok
          ? [{ date: rateDate, rate: createExchangeRate(parsedBase.value, parsedQuote.value, rate) }]
          : [];
      }),
    );
  }
  return (currency, date) => {
    const latest = ratesByCurrency.get(currency)?.findLast((entry) => entry.date <= date);
    return latest === undefined || latest.date < addDays(date, -MAX_RATE_AGE_DAYS) ? undefined : latest.rate;
  };
}
