// SPDX-License-Identifier: AGPL-3.0-only
import { parseCurrencyCode, parseIsoDate, type InstrumentType } from "@tego/core";
import { describe, expect, it } from "vitest";

import { createAlphaVantageProvider } from "./alpha-vantage-provider";

const KEY = "SECRET-KEY";
const usd = parseCurrencyCode("USD");
const today = parseIsoDate("2026-12-26");
if (!usd.ok || !today.ok) throw new Error("input");
const currency = usd.value;
const before = today.value;

/** The provider with a source that always answers `body`, and the addresses it asked for. */
function setUp(body: unknown, status = 200) {
  const urls: string[] = [];
  const provider = createAlphaVantageProvider({
    apiKey: KEY,
    fetch: (url) => {
      urls.push(url);
      const text = typeof body === "string" ? body : JSON.stringify(body);
      return Promise.resolve(new Response(text, { status }));
    },
  });
  const fetchPrices = (instrumentType: InstrumentType = "stock", symbol = "IBM") =>
    provider.fetchDailyPrices({ symbol, instrumentType, currency, before });
  return { provider, urls, fetchPrices };
}

const close = (value: unknown) => ({ "1. open": "1.0", "4. close": value, "5. volume": "0" });
const shares = (days: Record<string, unknown>) => ({ "Meta Data": {}, "Time Series (Daily)": days });

describe("Alpha Vantage provider", () => {
  it("reads closing prices exactly, newest first, without the day under way", async () => {
    const { urls, fetchPrices } = setUp(
      shares({
        "2026-12-23": close("280.0800"),
        "2026-12-26": close("284.5300"),
        "2026-12-24": close("0.123456789012"),
      }),
    );
    const result = await fetchPrices();
    if (!result.ok) throw new Error(result.error.code);
    expect(result.value.map(({ date, price }) => [date, price.amount.toString(), price.currency])).toEqual([
      ["2026-12-24", "0.123456789012", "USD"],
      ["2026-12-23", "280.08", "USD"],
    ]);
    expect(result.value[0]).toMatchObject({ symbol: "IBM", source: "alpha_vantage" });
    expect(urls).toEqual([
      `https://www.alphavantage.co/query?function=TIME_SERIES_DAILY&symbol=IBM&apikey=${KEY}`,
    ]);
  });

  it("asks for a coin's price in the product's currency", async () => {
    const { urls, fetchPrices } = setUp({
      "Time Series (Digital Currency Daily)": { "2026-12-25": close("46612.48000000") },
    });
    const result = await fetchPrices("crypto", "BTC");
    expect(result.ok && result.value.map(({ price }) => price.amount.toString())).toEqual(["46612.48"]);
    // A fund can trade under the same symbol, so coins are saved under another source.
    expect(result.ok && result.value[0]?.source).toBe("alpha_vantage_crypto");
    expect(urls[0]).toContain("function=DIGITAL_CURRENCY_DAILY&symbol=BTC&market=USD");
  });

  it("finds instruments, with what they're quoted in as the source writes it", async () => {
    const { provider, urls } = setUp({
      bestMatches: [
        {
          "1. symbol": "TSCO.LON",
          "2. name": "Tesco PLC",
          "3. type": "Equity",
          "4. region": "United Kingdom",
          "8. currency": "GBX",
        },
      ],
    });
    const result = await provider.searchInstruments("tesco & co");
    expect(result.ok && result.value).toEqual([
      { symbol: "TSCO.LON", name: "Tesco PLC", kind: "Equity", region: "United Kingdom", priceUnit: "GBX" },
    ]);
    expect(urls[0]).toContain("function=SYMBOL_SEARCH&keywords=tesco+%26+co");
  });

  // The source answers 200 to everything, and its messages can repeat the key.
  it.each([
    [
      "the daily limit",
      { Information: `We detected your API key as ${KEY}. The limit is 25.` },
      "rate_limited",
    ],
    ["the older limit message", { Note: "Thank you for using our API" }, "rate_limited"],
    ["an unknown symbol", { "Error Message": `Invalid API call with ${KEY}` }, "not_found"],
    ["no prices", {}, "not_found"],
    ["something that isn't JSON", "<html>", "invalid_response"],
    ["a malformed day", shares({ yesterday: close("1") }), "invalid_response"],
    ["a price that isn't a number", shares({ "2026-12-24": close("n/a") }), "invalid_response"],
    ["a negative price", shares({ "2026-12-24": close("-1") }), "invalid_response"],
    ["a price that isn't text", shares({ "2026-12-24": close(12.5) }), "invalid_response"],
  ])("reports %s without the key", async (_name, body, code) => {
    const result = await setUp(body).fetchPrices();
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe(code);
    expect(JSON.stringify(result)).not.toContain(KEY);
  });

  it("reports a service that fails or can't be reached, without the key", async () => {
    const failed = await setUp("down", 503).fetchPrices();
    expect(!failed.ok && failed.error.code).toBe("unavailable");
    const provider = createAlphaVantageProvider({
      apiKey: KEY,
      fetch: (url) => Promise.reject(new Error(`Failed: ${url}`)),
    });
    const unreachable = await provider.searchInstruments("x");
    expect(!unreachable.ok && unreachable.error.code).toBe("unavailable");
    expect(JSON.stringify(unreachable)).not.toContain(KEY);
  });
});
