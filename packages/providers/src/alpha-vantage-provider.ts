// SPDX-License-Identifier: AGPL-3.0-only
import { createMoney, err, ok, parseIsoDate, type InstrumentType, type Result } from "@tego/core";

import { type FetchFunction } from "./fetch-function";
import {
  type InstrumentMatch,
  type MarketDataProvider,
  type PriceQuote,
  type ProviderError,
} from "./provider-types";

const PROVIDER_ID = "alpha_vantage";
const COIN_SOURCE = "alpha_vantage_crypto";

const getSource = (instrumentType: InstrumentType): string =>
  instrumentType === "crypto" ? COIN_SOURCE : PROVIDER_ID;

/**
 * Daily closing prices of shares, funds and coins (ADR-0038). Each call is one request of the key's daily
 * allowance. The key travels in the address, and the source's messages can repeat it, so neither is ever
 * part of an error.
 */
export function createAlphaVantageProvider(options: {
  readonly apiKey: string;
  readonly fetch: FetchFunction;
  readonly timeoutMs?: number;
}): MarketDataProvider {
  async function query(
    parameters: Readonly<Record<string, string>>,
  ): Promise<Result<unknown, ProviderError>> {
    const url = new URL("https://www.alphavantage.co/query");
    for (const [name, value] of Object.entries(parameters)) url.searchParams.set(name, value);
    url.searchParams.set("apikey", options.apiKey);
    let response: Response;
    try {
      response = await options.fetch(url.toString(), {
        headers: { accept: "application/json" },
        signal: AbortSignal.timeout(options.timeoutMs ?? 15_000),
      });
    } catch {
      return failure("unavailable", "The price service could not be reached");
    }
    if (response.status === 429) return failure("rate_limited", "The price service is limiting requests");
    if (!response.ok) return failure("unavailable", `The price service answered ${String(response.status)}`);
    let body: unknown;
    try {
      body = await response.json();
    } catch {
      return failure("invalid_response", "The response is not JSON");
    }
    // It answers 200 to everything: a refusal is only a message in the body.
    if (read(body, "Information") !== undefined || read(body, "Note") !== undefined) {
      return failure("rate_limited", "The price service refused the request, usually for its daily limit");
    }
    if (read(body, "Error Message") !== undefined) {
      return failure("not_found", "The price service doesn't know this symbol");
    }
    return ok(body);
  }

  return {
    id: PROVIDER_ID,
    kind: "market_data",
    getSource,

    async searchInstruments(text) {
      const answer = await query({ function: "SYMBOL_SEARCH", keywords: text });
      if (!answer.ok) return answer;
      const rows = read(answer.value, "bestMatches");
      if (!Array.isArray(rows)) return failure("invalid_response", "Expected a list of matches");
      const matches: InstrumentMatch[] = [];
      for (const row of rows) {
        const symbol = read(row, "1. symbol");
        const name = read(row, "2. name");
        const kind = read(row, "3. type");
        const region = read(row, "4. region");
        const priceUnit = read(row, "8. currency");
        if (
          typeof symbol !== "string" ||
          typeof name !== "string" ||
          typeof kind !== "string" ||
          typeof region !== "string" ||
          typeof priceUnit !== "string"
        ) {
          return failure("invalid_response", "A match is malformed");
        }
        matches.push({ symbol, name, kind, region, priceUnit });
      }
      return ok(matches);
    },

    async fetchDailyPrices({ symbol, instrumentType, currency, before }) {
      const isCoin = instrumentType === "crypto";
      const answer = await query(
        isCoin
          ? { function: "DIGITAL_CURRENCY_DAILY", symbol, market: currency }
          : { function: "TIME_SERIES_DAILY", symbol },
      );
      if (!answer.ok) return answer;
      const days = read(
        answer.value,
        isCoin ? "Time Series (Digital Currency Daily)" : "Time Series (Daily)",
      );
      if (days === undefined) return failure("not_found", "The price service has no prices for this symbol");
      if (typeof days !== "object" || days === null) {
        return failure("invalid_response", "Expected prices by day");
      }
      const quotes: PriceQuote[] = [];
      for (const [day, values] of Object.entries(days)) {
        const date = parseIsoDate(day);
        const close = read(values, "4. close");
        if (!date.ok || typeof close !== "string" || !/^\d+(\.\d+)?$/.test(close)) {
          return failure("invalid_response", "A day's price is malformed");
        }
        if (date.value >= before) continue;
        quotes.push({
          symbol,
          date: date.value,
          price: createMoney(close, currency),
          source: getSource(instrumentType),
        });
      }
      return ok(quotes.sort((a, b) => b.date.localeCompare(a.date)));
    },
  };
}

const failure = (code: ProviderError["code"], message: string): Result<never, ProviderError> =>
  err({ code, providerId: PROVIDER_ID, message });

function read(value: unknown, key: string): unknown {
  return typeof value === "object" && value !== null ? Reflect.get(value, key) : undefined;
}
