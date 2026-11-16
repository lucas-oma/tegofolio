// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Validates every jurisdiction pack (or those given as arguments) and exits non-zero on any issue.
 * Usage: `pnpm packs:validate [code…]`
 */
import { loadJurisdictionRegistry } from "../load-jurisdiction-registry";

const codes = process.argv.slice(2);
const loaded = await loadJurisdictionRegistry(codes.length > 0 ? { codes } : {});

if (loaded.ok) {
  for (const pack of loaded.value) {
    process.stdout.write(
      `✓ ${pack.manifest.code}: ${pack.schemes.length} scheme(s), ${pack.parameterSeries.length} parameter series, ` +
        `${pack.verificationItems.length} open verification item(s)\n`,
    );
  }
} else {
  for (const issue of loaded.error) {
    process.stderr.write(`✗ ${issue.file}${issue.path === "" ? "" : ` › ${issue.path}`}: ${issue.message}\n`);
  }
  process.exitCode = 1;
}
