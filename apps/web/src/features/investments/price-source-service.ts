// SPDX-License-Identifier: AGPL-3.0-only
import { err, INSTRUMENT_TYPES, ok, type IsoDate, type Result } from "@tego/core";
import { type InstrumentMatch, type MarketDataProvider, type ProviderError } from "@tego/providers";

import { type AppError } from "../../server/domain-error-mapping";
import { type TenantContext } from "../../server/tenant-context";
import { type InvestmentRepository } from "./investment-repository";
import {
  type FollowPriceInput,
  type SearchPriceSourceInput,
  type StopFollowingPriceInput,
} from "./investment-schemas";
import { type SourcePriceRepository } from "./source-price-repository";

type Dependencies = {
  readonly investments: InvestmentRepository;
  /** `undefined` when this deployment has automatic prices off. */
  readonly marketData: MarketDataProvider | undefined;
  readonly asOf: IsoDate;
};

function toAppError({ code }: ProviderError): AppError {
  switch (code) {
    case "not_found":
      return { code: "price_symbol_not_found" };
    case "rate_limited":
      return { code: "price_service_limit" };
    case "unavailable":
    case "invalid_response":
    case "unsupported":
      return { code: "price_service_unavailable" };
  }
}

/** Finds what the source has prices for. Uses one of the day's requests. */
export async function searchPriceSource(
  _context: TenantContext,
  input: SearchPriceSourceInput,
  { marketData }: Pick<Dependencies, "marketData">,
): Promise<Result<readonly InstrumentMatch[], AppError>> {
  if (marketData === undefined) return err({ code: "automatic_prices_off" });
  const found = await marketData.searchInstruments(input.query);
  return found.ok ? found : err(toAppError(found.error));
}

/**
 * Makes an investment follow a symbol's prices, once the source has answered with some: a symbol that has
 * none is never chosen. Only a symbol quoted in the investment's own currency works, because reading pence
 * as pounds would show 100 times the value.
 */
export async function followPrice(
  context: TenantContext,
  input: FollowPriceInput,
  dependencies: Dependencies & { readonly sourcePrices: SourcePriceRepository },
): Promise<Result<void, AppError>> {
  const { investments, marketData, sourcePrices, asOf } = dependencies;
  if (marketData === undefined) return err({ code: "automatic_prices_off" });
  const investment = await investments.findInvestment(context.tenantId, input.positionId);
  if (investment === undefined) return err({ code: "position_not_found" });
  const { currency } = investment.history;
  if (input.priceUnit !== currency) return err({ code: "price_unit_mismatch" });
  const instrumentType = INSTRUMENT_TYPES.find((type) => type === investment.instrumentType);
  if (instrumentType === undefined) return err({ code: "position_not_found" });
  const symbol = instrumentType === "crypto" ? input.symbol.toUpperCase() : input.symbol;
  const fetched = await marketData.fetchDailyPrices({ symbol, instrumentType, currency, before: asOf });
  if (!fetched.ok) return err(toAppError(fetched.error));
  if (fetched.value.length === 0) return err({ code: "price_symbol_not_found" });
  await sourcePrices.savePrices(fetched.value);
  const source = marketData.getSource(instrumentType);
  const outcome = await investments.changeInvestment(
    context.tenantId,
    input.positionId,
    async (_, ledger) => {
      await ledger.setPriceSource({ source, symbol, checkedOn: asOf });
      return ok(undefined);
    },
  );
  return outcome ?? err({ code: "position_not_found" });
}

/** Goes back to typing the prices. The last automatic one stays, as if typed, so its value doesn't vanish. */
export async function stopFollowingPrice(
  context: TenantContext,
  input: StopFollowingPriceInput,
  { investments }: Pick<Dependencies, "investments">,
): Promise<Result<void, AppError>> {
  const outcome = await investments.changeInvestment(
    context.tenantId,
    input.positionId,
    async ({ priceSource, history: { prices } }, ledger) => {
      if (priceSource === null) return ok(undefined);
      const [latest] = prices;
      if (latest !== undefined && !latest.isManual) {
        await ledger.setPrice({ date: latest.date, amount: latest.price.amount.toFixed() });
      }
      await ledger.setPriceSource(null);
      return ok(undefined);
    },
  );
  return outcome ?? err({ code: "position_not_found" });
}
