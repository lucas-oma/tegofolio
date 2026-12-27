// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Rewrites packages/jurisdictions/py/price-index.json from the International Monetary Fund's public data: consumer
 * prices in Paraguay, all items, as the central bank reports them. The figures belong to the IMF, not to this
 * project: commercial use needs its permission (see "source.note"). Run it when a new month is out:
 * `pnpm packs:refresh-py-prices`, then `pnpm packs:validate`, and review the changes.
 */
import { writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const SERIES = "PRY.CPI._T.IX.M";
const FIRST_MONTH = "2007-01";

const response = await fetch(
  `https://api.imf.org/external/sdmx/2.1/data/IMF.STA,CPI/${SERIES}?startPeriod=${FIRST_MONTH}`,
  { headers: { accept: "application/xml" }, signal: AbortSignal.timeout(60_000) },
);
if (!response.ok) throw new Error(`The IMF answered ${response.status}`);
const xml = await response.text();

const months = new Map();
const basePeriods = new Set();
for (const [, attributes] of xml.matchAll(/<Obs\s([^>]*?)\/?>/g)) {
  const read = (name) => new RegExp(`\\b${name}="([^"]*)"`).exec(attributes)?.[1] ?? "";
  const [, year, month] = /^(\d{4})-M(0[1-9]|1[0-2])$/.exec(read("TIME_PERIOD")) ?? [];
  const value = read("OBS_VALUE");
  // A month without a figure was never published.
  if (year === undefined || !/^\d+(\.\d+)?$/.test(value)) continue;
  months.set(`${year}-${month}`, value);
  basePeriods.add(read("REFERENCE_PERIOD"));
}
if (months.size === 0) throw new Error("The IMF sent no data");
// Figures with different bases can't be compared with each other.
if (basePeriods.size !== 1) throw new Error(`More than one base period: ${[...basePeriods].join(", ")}`);

const header = {
  publisher: "International Monetary Fund, Consumer Price Index (CPI)",
  source: {
    url: "https://data.imf.org/en/datasets/IMF.STA:CPI",
    note: `Source: International Monetary Fund, Consumer Price Index (CPI), https://data.imf.org/en/datasets/IMF.STA:CPI. Paraguay, all items, monthly index (${[...basePeriods][0]} = 100), series ${SERIES}, unchanged. These figures aren't covered by this project's license: whoever uses or passes them on must follow the IMF's terms (https://www.imf.org/en/About/copyright-and-terms), which require crediting it and asking copyright@imf.org for permission before any commercial use.`,
  },
  retrievedOn: new Date().toISOString().slice(0, 10),
};
const rows = [...months]
  .sort(([a], [b]) => a.localeCompare(b))
  .map(
    ([month, value]) =>
      `    ${JSON.stringify({ month, value }).replace("{", "{ ").replace("}", " }").replaceAll(":", ": ").replace(",", ", ")}`,
  );
await writeFile(
  fileURLToPath(new URL("../packages/jurisdictions/py/price-index.json", import.meta.url)),
  `${JSON.stringify(header, null, 2).slice(0, -2)},\n  "months": [\n${rows.join(",\n")}\n  ]\n}\n`,
);
process.stdout.write(`Wrote ${months.size} months, until ${[...months.keys()].sort().at(-1)}\n`);
