// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Rewrites packages/jurisdictions/us/institution-directory.json from the FDIC's public list of banks that are
 * open and insured. Usage: `pnpm packs:refresh-us-banks`, then `pnpm packs:validate` and review the changes.
 */
import { writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const FIELDS = ["NAME", "CITY", "STALP", "BKCLASS", "ASSET"];
const LIMIT = 10_000;
const url = new URL("https://api.fdic.gov/banks/institutions");
url.search = new URLSearchParams({
  filters: "ACTIVE:1",
  fields: FIELDS.join(","),
  sort_by: "ASSET",
  sort_order: "DESC",
  limit: String(LIMIT),
}).toString();

/** The FDIC's charter classes. The rest are left out: `NC` and `NS`, for example, aren't insured. */
const TYPE_BY_CLASS = {
  N: "bank",
  SM: "bank",
  NM: "bank",
  SI: "bank",
  OI: "bank",
  SB: "savings_association",
  SL: "savings_association",
};

const response = await fetch(url, { signal: AbortSignal.timeout(60_000) });
if (!response.ok) throw new Error(`The FDIC answered ${response.status}`);
const { data, meta } = await response.json();
if (!Array.isArray(data) || data.length === 0 || data.length !== meta.total) {
  throw new Error(`Incomplete list: ${data?.length} of ${meta?.total}`);
}

const byLabel = new Map();
const skipped = [];
for (const { data: bank } of data) {
  const type = TYPE_BY_CLASS[bank.BKCLASS];
  if (type === undefined || !bank.NAME || !bank.CITY || !bank.STALP) {
    skipped.push(`${bank.NAME} (${bank.BKCLASS})`);
    continue;
  }
  const entry = { name: bank.NAME.trim(), place: `${bank.CITY.trim()}, ${bank.STALP}`, type };
  // Insured branches of one foreign bank in the same city are listed apart; people know them as one.
  const label = `${entry.name} (${entry.place})`.toLowerCase();
  if (!byLabel.has(label)) byLabel.set(label, entry);
}

const header = {
  source: {
    url: "https://api.fdic.gov/banks/docs/",
    note: "FDIC BankFind, institutions with ACTIVE = 1 (open and insured), largest first. The place is the main office's.",
  },
  retrievedOn: new Date().toISOString().slice(0, 10),
};
const rows = [...byLabel.values()].map((entry) => `    ${JSON.stringify(entry)}`).join(",\n");
const output = fileURLToPath(
  new URL("../packages/jurisdictions/us/institution-directory.json", import.meta.url),
);
await writeFile(
  output,
  `${JSON.stringify(header, null, 2).slice(0, -2)},\n  "institutions": [\n${rows}\n  ]\n}\n`,
);
process.stdout.write(`Wrote ${byLabel.size} banks. Left out: ${skipped.join("; ") || "none"}\n`);
