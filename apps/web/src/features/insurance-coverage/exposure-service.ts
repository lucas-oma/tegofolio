// SPDX-License-Identifier: AGPL-3.0-only
import {
  calculateExposure,
  createExchangeRate,
  err,
  ok,
  parseCurrencyCode,
  type CurrencyCode,
  type ExchangeRate,
  type Exposure,
  type Result,
} from "@tego/core";

import { type AppError } from "../../server/domain-error-mapping";
import { type TenantContext } from "../../server/tenant-context";
import { type FxRateRepository } from "../fx/fx-rate-repository";
import { type NamedInstitution } from "./coverage-repository";
import { type HouseholdCoverage } from "./coverage-service";
import { listNetWorthItems } from "./frozen-money";

/** Institutions of one group count as one. */
export function getExposureKey({ groupKey, institutionId }: NamedInstitution): string {
  return groupKey ?? institutionId;
}

/** How much of net worth depends on each institution (ADR-0027 §4), from an evaluated coverage. */
export async function getHouseholdExposure(
  context: TenantContext,
  coverage: HouseholdCoverage,
  dependencies: { readonly baseCurrency: CurrencyCode; readonly fxRates: FxRateRepository },
): Promise<Result<Exposure, AppError>> {
  const { baseCurrency, fxRates } = dependencies;
  const items = listNetWorthItems(coverage);
  // Claims on a failed institution are already out of net worth.
  const uncovered = coverage.institutions
    .filter(({ resolution }) => resolution === undefined)
    .flatMap(({ units }) => units.map((unit) => unit.uncovered));
  const currencies = new Set(
    [...items.map(({ value }) => value), ...uncovered].map(({ currency }) => currency),
  );
  currencies.delete(baseCurrency);
  const rates: ExchangeRate[] = [];
  const missing: CurrencyCode[] = [];
  for (const currency of currencies) {
    const stored = await fxRates.findLatestRate(context.tenantId, currency, baseCurrency, {
      onOrBefore: coverage.asOf,
    });
    const base = parseCurrencyCode(stored?.base ?? "");
    const quote = parseCurrencyCode(stored?.quote ?? "");
    if (stored !== undefined && base.ok && quote.ok) {
      rates.push(createExchangeRate(base.value, quote.value, stored.rate));
    } else missing.push(currency);
  }
  if (missing.length > 0) return err({ code: "missing_fx_rate", details: { currencies: missing } });

  const exposure = calculateExposure({
    baseCurrency,
    rates,
    uncovered,
    holdings: items.map(({ value, isDebt, holding }) => ({
      institutionKey: holding?.issuer === undefined ? undefined : getExposureKey(holding.issuer),
      value,
      isDebt,
      isSubordinated: holding?.instrumentType === "bank_subordinated_bond",
    })),
  });
  return exposure.ok ? ok(exposure.value) : err({ code: "missing_fx_rate" });
}
