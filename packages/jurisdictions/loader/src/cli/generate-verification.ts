// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Writes `docs/verification.md` from all packs. With `--check`, it writes nothing and exits non-zero if
 * the committed file is out of date (used in CI).
 * Usage: `pnpm verification:generate` / `pnpm verification:check`
 */
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { DEFAULT_PACKS_DIRECTORY, loadJurisdictionRegistry } from "../load-jurisdiction-registry";
import { renderVerificationReport } from "../render-verification-report";

const isCheck = process.argv.includes("--check");
const reportPath = path.join(DEFAULT_PACKS_DIRECTORY, "..", "..", "docs", "verification.md");

const loaded = await loadJurisdictionRegistry({});
if (!loaded.ok) {
  process.stderr.write("Packs are invalid; run `pnpm packs:validate` for details.\n");
  process.exit(1);
}

const report = renderVerificationReport(loaded.value.flatMap((pack) => pack.verificationItems));

if (isCheck) {
  const current = await readFile(reportPath, "utf8").catch(() => "");
  if (current !== report) {
    process.stderr.write("docs/verification.md is out of date; run `pnpm verification:generate`.\n");
    process.exitCode = 1;
  }
} else {
  await writeFile(reportPath, report);
  process.stdout.write(`Wrote ${reportPath}\n`);
}
