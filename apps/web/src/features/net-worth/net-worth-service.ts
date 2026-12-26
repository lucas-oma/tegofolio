// SPDX-License-Identifier: AGPL-3.0-only
import {
  calculateNetWorth,
  createExchangeRate,
  err,
  ok,
  parseCurrencyCode,
  type CurrencyCode,
  type NetWorth,
  type Result,
} from "@tego/core";

import { type AppError } from "../../server/domain-error-mapping";
import { type TenantContext } from "../../server/tenant-context";
import { type FxRateRepository, type StoredFxRate } from "../fx/fx-rate-repository";
import { type HouseholdCoverage } from "../insurance-coverage/coverage-service";
import {
  listFrozenInstitutions,
  listNetWorthItems,
  type FrozenInstitution,
} from "../insurance-coverage/frozen-money";

/** Net worth plus the stored rates behind it (date and origin, shown next to converted amounts). */
export type NetWorthSummary = NetWorth & {
  readonly rates: readonly StoredFxRate[];
  /** Failed institutions with the household's money, and how it was counted. */
  readonly frozen: readonly FrozenInstitution[];
};

/**
 * The household's net worth in `baseCurrency`, from its evaluated coverage, so both always use the same
 * values and date. Debts are subtracted, an account shared with someone outside the household counts only for the
 * members' part (ADR-0027), and money at a failed institution counts for what's insured (ADR-0028 §3).
 */
export async function getNetWorth(
  context: TenantContext,
  coverage: HouseholdCoverage,
  dependencies: { readonly baseCurrency: CurrencyCode; readonly fxRates: FxRateRepository },
): Promise<Result<NetWorthSummary, AppError>> {
  const { baseCurrency, fxRates } = dependencies;
  const balances = listNetWorthItems(coverage).map(({ value, isDebt }) => ({ principal: value, isDebt }));

  const foreignCurrencies = [...new Set(balances.map(({ principal }) => principal.currency))].filter(
    (currency) => currency !== baseCurrency,
  );
  const stored: StoredFxRate[] = [];
  for (const currency of foreignCurrencies) {
    const rate = await fxRates.findLatestRate(context.tenantId, currency, baseCurrency, {
      onOrBefore: coverage.asOf,
    });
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
  return ok({ ...netWorth.value, rates: stored, frozen: listFrozenInstitutions(coverage) });
}
