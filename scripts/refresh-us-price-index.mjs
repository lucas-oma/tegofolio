// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Rewrites packages/jurisdictions/us/price-index.json from the Bureau of Labor Statistics' public data: consumer
 * prices in US cities, all items, not seasonally adjusted. Run it when a new month is out:
 * `pnpm packs:refresh-us-prices`, then `pnpm packs:validate`, and review the changes.
 */
import { writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const SERIES = "CUUR0000SA0";
const FIRST_YEAR = 2007;
/** What one request can cover without a key. */
const YEARS_PER_REQUEST = 10;

const today = new Date().toISOString().slice(0, 10);
const thisYear = Number(today.slice(0, 4));
const months = new Map();
for (let year = FIRST_YEAR; year <= thisYear; year += YEARS_PER_REQUEST) {
  const until = Math.min(year + YEARS_PER_REQUEST - 1, thisYear);
  const response = await fetch(
    `https://api.bls.gov/publicAPI/v2/timeseries/data/${SERIES}?startyear=${year}&endyear=${until}`,
    { signal: AbortSignal.timeout(60_000) },
  );
  if (!response.ok) throw new Error(`The BLS answered ${response.status}`);
  const { status, message, Results } = await response.json();
  const rows = Results?.series?.[0]?.data;
  if (status !== "REQUEST_SUCCEEDED" || !Array.isArray(rows) || rows.length === 0) {
    throw new Error(`The BLS sent no data for ${year}–${until}: ${message?.join("; ")}`);
  }
  for (const { year: rowYear, period, value } of rows) {
    // M13 is the year's average. "-" is a month that was never published.
    if (/^M(0[1-9]|1[0-2])$/.test(period) && /^\d+(\.\d+)?$/.test(value)) {
      months.set(`${rowYear}-${period.slice(1)}`, value);
    }
  }
}

const header = {
  publisher: "U.S. Bureau of Labor Statistics",
  source: {
    url: `https://data.bls.gov/timeseries/${SERIES}`,
    note: "U.S. Bureau of Labor Statistics, CPI-U, U.S. city average, all items, not seasonally adjusted (1982-84 = 100). BLS.gov cannot vouch for the data or analyses derived from these data after the data have been retrieved from BLS.gov.",
  },
  retrievedOn: today,
};
const rows = [...months]
  .sort(([a], [b]) => a.localeCompare(b))
  .map(([month, value]) => `    ${JSON.stringify({ month, value })}`);
await writeFile(
  fileURLToPath(new URL("../packages/jurisdictions/us/price-index.json", import.meta.url)),
  `${JSON.stringify(header, null, 2).slice(0, -2)},\n  "months": [\n${rows.join(",\n")}\n  ]\n}\n`,
);
process.stdout.write(`Wrote ${months.size} months, until ${[...months.keys()].sort().at(-1)}\n`);
