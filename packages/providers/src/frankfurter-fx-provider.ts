// SPDX-License-Identifier: AGPL-3.0-only
import { Decimal, err, ok, parseIsoDate, type CurrencyCode, type Result } from "@tego/core";

import { type FxProvider, type FxQuote, type ProviderError } from "./provider-types";

/** The subset of `fetch` the provider uses, so tests can inject a fake. */
export type FetchFunction = (input: string, init?: RequestInit) => Promise<Response>;

/**
 * Exchange rates from a Frankfurter API instance (open source, MIT; https://frankfurter.dev), restricted to
 * one upstream publisher (`providers=<upstream>`), e.g. a central bank. Requests carry only currency codes
 * and a date. The date stored is the one the response reports: for a day without a publication, the
 * upstream's previous one (ADR-0022).
 */
export function createFrankfurterFxProvider(options: {
  /** Recorded as the `source` of every rate. */
  readonly id: string;
  readonly upstream: string;
  /** API root, e.g. `https://api.frankfurter.dev` or a self-hosted instance. */
  readonly baseUrl: string;
  readonly fetch: FetchFunction;
  readonly timeoutMs?: number;
}): FxProvider {
  const failure = (code: ProviderError["code"], message: string): Result<never, ProviderError> =>
    err({ code, providerId: options.id, message });

  return {
    id: options.id,
    kind: "fx",
    async fetchRates({ base, quotes, date }) {
      const url = new URL(
        "v2/rates",
        options.baseUrl.endsWith("/") ? options.baseUrl : `${options.baseUrl}/`,
      );
      url.searchParams.set("base", base);
      url.searchParams.set("quotes", quotes.join(","));
      url.searchParams.set("providers", options.upstream);
      url.searchParams.set("date", date);

      let response: Response;
      try {
        response = await options.fetch(url.toString(), {
          headers: { accept: "application/json" },
          signal: AbortSignal.timeout(options.timeoutMs ?? 15_000),
        });
      } catch {
        return failure("unavailable", "The rate service could not be reached");
      }
      if (response.status === 429)
        return failure("rate_limited", "The rate service is rate limiting requests");
      if (response.status === 404) return failure("not_found", "No rates for this request");
      if (!response.ok) return failure("unavailable", `The rate service answered ${String(response.status)}`);

      let body: unknown;
      try {
        body = await response.json();
      } catch {
        return failure("invalid_response", "The response is not JSON");
      }
      if (!Array.isArray(body)) return failure("invalid_response", "Expected a list of rates");

      const requested = new Map<string, CurrencyCode>(quotes.map((quote) => [quote, quote]));
      const rates: FxQuote[] = [];
      for (const row of body) {
        const parsed = parseRow(row, base, requested, date);
        if (parsed === undefined) return failure("invalid_response", "A rate row is malformed or unexpected");
        rates.push({ ...parsed, source: options.id });
      }
      return ok(rates);
    },
  };
}

function parseRow(
  row: unknown,
  base: CurrencyCode,
  requestedQuotes: ReadonlyMap<string, CurrencyCode>,
  requestedDate: string,
): Omit<FxQuote, "source"> | undefined {
  if (typeof row !== "object" || row === null) return undefined;
  const date: unknown = Reflect.get(row, "date");
  const rowBase: unknown = Reflect.get(row, "base");
  const quote: unknown = Reflect.get(row, "quote");
  const rate: unknown = Reflect.get(row, "rate");
  if (typeof date !== "string" || typeof quote !== "string" || typeof rate !== "number") return undefined;
  const quoteCurrency = requestedQuotes.get(quote);
  if (rowBase !== base || quoteCurrency === undefined) return undefined;
  const parsedDate = parseIsoDate(date);
  // A rate can't be for a later day than the one asked for.
  if (!parsedDate.ok || parsedDate.value > requestedDate) return undefined;
  if (!Number.isFinite(rate) || rate <= 0) return undefined;
  // JSON numbers become decimals through their shortest round-trip form; no arithmetic on floats.
  const value = new Decimal(String(rate));
  return { base, quote: quoteCurrency, date: parsedDate.value, value };
}
