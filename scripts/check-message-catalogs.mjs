// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Every message catalog must have exactly the keys of the default (English) catalog, with non-empty
 * strings. Missing keys in code are already compile errors (typed messages); this catches catalogs
 * drifting apart. Usage: `pnpm messages:check`
 */
import { readdirSync, readFileSync } from "node:fs";

const DIRECTORY = "apps/web/messages";
const DEFAULT_CATALOG = "en.json";

function flatten(value, prefix = "") {
  return Object.entries(value).flatMap(([key, entry]) =>
    entry !== null && typeof entry === "object"
      ? flatten(entry, `${prefix}${key}.`)
      : [[`${prefix}${key}`, entry]],
  );
}

const load = (file) => new Map(flatten(JSON.parse(readFileSync(`${DIRECTORY}/${file}`, "utf8"))));
const reference = load(DEFAULT_CATALOG);
const problems = [];

for (const file of readdirSync(DIRECTORY).filter((name) => name.endsWith(".json"))) {
  const catalog = load(file);
  for (const [key, value] of catalog) {
    if (typeof value !== "string" || value.trim() === "")
      problems.push(`${file}: "${key}" is empty or not text`);
    if (!reference.has(key)) problems.push(`${file}: "${key}" doesn't exist in ${DEFAULT_CATALOG}`);
  }
  for (const key of reference.keys()) {
    if (!catalog.has(key)) problems.push(`${file}: missing "${key}"`);
  }
}

if (problems.length > 0) {
  process.stderr.write(`Message catalog problems:\n- ${problems.join("\n- ")}\n`);
  process.exit(1);
}
process.stdout.write(`✓ message catalogs consistent (${reference.size} keys)\n`);
