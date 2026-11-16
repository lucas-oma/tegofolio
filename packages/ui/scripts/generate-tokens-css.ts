// SPDX-License-Identifier: AGPL-3.0-only
/** Writes `src/styles/tokens.css`. Usage: `pnpm tokens:generate` */
import { writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import { renderTokensCss } from "./render-tokens-css";

const outputPath = fileURLToPath(new URL("../src/styles/tokens.css", import.meta.url));
await writeFile(outputPath, renderTokensCss());
process.stdout.write(`Wrote ${outputPath}\n`);
