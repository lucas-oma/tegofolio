// SPDX-License-Identifier: AGPL-3.0-only
/** Fails if a tracked source file lacks the AGPL SPDX header in its first lines. Usage: `pnpm spdx:check` */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const HEADER = "SPDX-License-Identifier: AGPL-3.0-only";
const EXCLUDED = [/(^|\/)next-env\.d\.ts$/, /(^|\/)drizzle\//];

const files = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], {
  encoding: "utf8",
})
  .split("\n")
  .filter((file) => /\.(ts|tsx|js|mjs|css)$/.test(file))
  .filter((file) => !EXCLUDED.some((pattern) => pattern.test(file)));

const missing = files.filter(
  (file) => !readFileSync(file, "utf8").split("\n", 3).join("\n").includes(HEADER),
);

if (missing.length > 0) {
  process.stderr.write(`Missing "${HEADER}" header:\n- ${missing.join("\n- ")}\n`);
  process.exit(1);
}
process.stdout.write(`✓ ${files.length} source files have the license header\n`);
