// SPDX-License-Identifier: AGPL-3.0-only
import { parseCurrencyCode, parseIsoDate, type CurrencyCode, type IsoDate } from "@tego/core";
import { describe, expect, it } from "vitest";

import { createFrankfurterFxProvider } from "./frankfurter-fx-provider";

function currency(code: string): CurrencyCode {
  const parsed = parseCurrencyCode(code);
  if (!parsed.ok) throw new Error(code);
  return parsed.value;
}

function d(value: string): IsoDate {
  const parsed = parseIsoDate(value);
  if (!parsed.ok) throw new Error(value);
  return parsed.value;
}

/** A fetch that records the URL and answers with `body` and `status`. */
function fakeFetch(body: unknown, status = 200) {
  const urls: string[] = [];
  const fetch = (input: string | URL | Request) => {
    urls.push(input instanceof Request ? input.url : String(input));
    return Promise.resolve(new Response(JSON.stringify(body), { status }));
  };
  return { fetch, urls };
}

const request = {
  base: currency("USD"),
  quotes: [currency("PYG")],
  from: d("2026-11-07"),
  to: d("2026-11-08"),
};

function provider(fetch: ReturnType<typeof fakeFetch>["fetch"]) {
  return createFrankfurterFxProvider({
    id: "frankfurter_bcp",
    upstream: "BCP",
    baseUrl: "https://fx.example.org/",
    fetch,
  });
}

describe("Frankfurter FX provider", () => {
  it("asks the configured upstream only and keeps the date the source reports", async () => {
    // A Saturday: the BCP's last publication is Friday's, and the response says so.
    const { fetch, urls } = fakeFetch([{ date: "2026-11-06", base: "USD", quote: "PYG", rate: 6480.35 }]);
    const result = await provider(fetch).fetchRates(request);
    expect(urls).toEqual([
      "https://fx.example.org/v2/rates?base=USD&quotes=PYG&providers=BCP&from=2026-11-07&to=2026-11-08",
    ]);
    if (!result.ok) throw new Error(result.error.code);
    expect(result.value).toHaveLength(1);
    expect(result.value[0]).toMatchObject({
      base: "USD",
      quote: "PYG",
      date: "2026-11-06",
      source: "frankfurter_bcp",
    });
    expect(result.value[0]?.value.toFixed()).toBe("6480.35");
  });

  it("converts JSON numbers through their shortest decimal form, including small rates", async () => {
    const { fetch } = fakeFetch([
      { date: "2026-11-06", base: "USD", quote: "PYG", rate: 6060.86 },
      { date: "2026-11-06", base: "USD", quote: "PYG", rate: 1e-7 },
    ]);
    const result = await provider(fetch).fetchRates(request);
    expect(result.ok && result.value.map(({ value }) => value.toFixed())).toEqual(["6060.86", "0.0000001"]);
  });

  it("rejects malformed rows and rates for pairs that weren't asked", async () => {
    for (const body of [
      [{ date: "2026-11-06", base: "USD", quote: "PYG", rate: -1 }],
      [{ date: "2026-11-06", base: "USD", quote: "PYG", rate: "6480.35" }],
      [{ date: "2026-13-06", base: "USD", quote: "PYG", rate: 1 }],
      [{ date: "2026-11-06", base: "EUR", quote: "PYG", rate: 1 }],
      [{ date: "2026-11-09", base: "USD", quote: "PYG", rate: 1 }],
      { error: "nope" },
    ]) {
      const result = await provider(fakeFetch(body).fetch).fetchRates(request);
      expect(result, JSON.stringify(body)).toMatchObject({ ok: false, error: { code: "invalid_response" } });
    }
  });

  it("maps HTTP and network failures to provider errors", async () => {
    expect(await provider(fakeFetch({}, 429).fetch).fetchRates(request)).toMatchObject({
      ok: false,
      error: { code: "rate_limited", providerId: "frankfurter_bcp" },
    });
    expect(await provider(fakeFetch({}, 404).fetch).fetchRates(request)).toMatchObject({
      ok: false,
      error: { code: "not_found" },
    });
    expect(await provider(fakeFetch({}, 503).fetch).fetchRates(request)).toMatchObject({
      ok: false,
      error: { code: "unavailable" },
    });
    const offline = () => Promise.reject(new TypeError("fetch failed"));
    expect(await provider(offline).fetchRates(request)).toMatchObject({
      ok: false,
      error: { code: "unavailable" },
    });
  });
});
