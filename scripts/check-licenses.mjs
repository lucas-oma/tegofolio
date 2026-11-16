// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Fails if any production dependency has a license that isn't compatible with distributing Tego under
 * AGPL-3.0 (CONTRIBUTING §0). Usage: `pnpm licenses:check`
 */
import { execFileSync } from "node:child_process";

/** Licenses we can ship with AGPL-3.0 code. */
const ALLOWED = new Set([
  "MIT",
  "MIT-0",
  "ISC",
  "0BSD",
  "BSD-2-Clause",
  "BSD-3-Clause",
  "Apache-2.0",
  "BlueOak-1.0.0",
  "Unlicense",
  "CC0-1.0",
  // Weak copyleft, used unmodified as separate files.
  "MPL-2.0",
  "LGPL-2.1-or-later",
  "LGPL-3.0-or-later",
  // Strong copyleft compatible with AGPL-3.0.
  "GPL-3.0-or-later",
  "AGPL-3.0-only",
  "AGPL-3.0-or-later",
  // Data and fonts distributed alongside the code, not merged into it.
  "CC-BY-4.0",
  "OFL-1.1",
]);

/** Whether an SPDX expression is acceptable: any branch of `OR`, every part of `AND`. */
function isAllowed(expression) {
  const cleaned = expression.replace(/[()]/g, "").trim();
  if (cleaned.includes(" OR ")) return cleaned.split(" OR ").some((part) => isAllowed(part));
  if (cleaned.includes(" AND ")) return cleaned.split(" AND ").every((part) => isAllowed(part));
  return ALLOWED.has(cleaned);
}

const report = JSON.parse(
  execFileSync("pnpm", ["-r", "licenses", "list", "--prod", "--json"], {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  }),
);

const violations = Object.entries(report)
  .filter(([license]) => !isAllowed(license))
  .flatMap(([license, packages]) =>
    packages.map((entry) => `${entry.name}@${entry.versions.join(",")}: ${license}`),
  );

if (violations.length > 0) {
  process.stderr.write(`Incompatible or unknown licenses:\n- ${violations.join("\n- ")}\n`);
  process.exit(1);
}
const packageCount = Object.values(report).reduce((sum, packages) => sum + packages.length, 0);
process.stdout.write(`✓ ${packageCount} production packages, all with compatible licenses\n`);
