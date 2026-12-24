// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Runs a command with the repository-root `.env` loaded, so `pnpm dev` and `pnpm test:e2e` work from a
 * fresh clone. Variables already set (CI, a shell export) win over the file. Usage:
 *   node scripts/with-root-env.mjs <command> [args…]
 */
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { parseEnv } from "node:util";

const envFile = new URL("../../../.env", import.meta.url);
if (existsSync(envFile)) {
  for (const [name, value] of Object.entries(parseEnv(readFileSync(envFile, "utf8")))) {
    process.env[name] ??= value;
  }
}

const [command, ...args] = process.argv.slice(2);
if (command === undefined) {
  process.stderr.write("Usage: node scripts/with-root-env.mjs <command> [args…]\n");
  process.exit(2);
}
const child = spawn(command, args, { stdio: "inherit", env: process.env });
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => child.kill(signal));
}
child.on("exit", (code, signal) => process.exit(code ?? (signal === null ? 0 : 1)));
