// SPDX-License-Identifier: AGPL-3.0-only
import {
  calculateNetWorth,
  createExchangeRate,
  createMoney,
  err,
  ok,
  parseCurrencyCode,
  type CurrencyCode,
  type IsoDate,
  type NetWorth,
  type PositionBalance,
  type Result,
} from "@tego/core";

import { type AppError } from "../../server/domain-error-mapping";
import { type TenantContext } from "../../server/tenant-context";
import { type BalanceRepository } from "../balances/balance-repository";
import { calculateDepositValue } from "../fixed-income/calculate-deposit-value";
import { type CalendarLoader } from "../fixed-income/cashflow-service";
import { type FxRateRepository, type StoredFxRate } from "../fx/fx-rate-repository";

/** Net worth plus the stored rates behind it (date and origin, shown next to converted amounts). */
export type NetWorthSummary = NetWorth & { readonly rates: readonly StoredFxRate[] };

/**
 * The household's net worth in `baseCurrency` on `asOf`: deposits valued from their terms (principal plus
 * accrued interest), everything else from its latest balance.
 */
export async function getNetWorth(
  context: TenantContext,
  baseCurrency: CurrencyCode,
  dependencies: {
    readonly balances: BalanceRepository;
    readonly fxRates: FxRateRepository;
    readonly loadCalendar: CalendarLoader;
    readonly asOf: IsoDate;
  },
): Promise<Result<NetWorthSummary, AppError>> {
  const repositories = dependencies;
  const positions = await repositories.balances.listPositionsWithLatestBalance(context.tenantId);
  const balances: PositionBalance[] = [];
  for (const position of positions) {
    const currency = parseCurrencyCode(position.instrument.currency);
    if (!currency.ok) continue;
    if (position.instrument.valuationMode === "accrual") {
      const value = await calculateDepositValue({
        terms: position.instrument.terms,
        currency: currency.value,
        asOf: dependencies.asOf,
        loadCalendar: dependencies.loadCalendar,
      });
      if (value !== undefined) balances.push(value);
      continue;
    }
    if (position.latest === null) continue;
    const { principalAmount, accruedInterestAmount } = position.latest;
    balances.push({
      principal: createMoney(principalAmount, currency.value),
      accruedInterest:
        accruedInterestAmount === null ? undefined : createMoney(accruedInterestAmount, currency.value),
    });
  }

  const foreignCurrencies = [...new Set(balances.map(({ principal }) => principal.currency))].filter(
    (currency) => currency !== baseCurrency,
  );
  const stored: StoredFxRate[] = [];
  for (const currency of foreignCurrencies) {
    const rate = await repositories.fxRates.findLatestRate(context.tenantId, currency, baseCurrency);
    if (rate !== undefined) stored.push(rate);
  }
  const rates = stored.flatMap((rate) => {
    const base = parseCurrencyCode(rate.base);
    const quote = parseCurrencyCode(rate.quote);
    return base.ok && quote.ok ? [createExchangeRate(base.value, quote.value, rate.rate)] : [];
  });

  const netWorth = calculateNetWorth({ baseCurrency, balances, rates });
  if (!netWorth.ok) {
    return err({
      code: "missing_fx_rate",
      details: { currencies: netWorth.error.details?.["currencies"] ?? [] },
    });
  }
  return ok({ ...netWorth.value, rates: stored });
}
