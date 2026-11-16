// SPDX-License-Identifier: AGPL-3.0-only
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { CATEGORY_COLORS, COLOR_TOKEN_NAMES, DARK_THEME, LIGHT_THEME } from "../src/tokens";
import { fromOklchCss, renderTokensCss, toOklchCss } from "./render-tokens-css";

describe("tokens.css", () => {
  it("is up to date with tokens.ts (run `pnpm tokens:generate`)", async () => {
    const committed = await readFile(
      fileURLToPath(new URL("../src/styles/tokens.css", import.meta.url)),
      "utf8",
    );
    expect(committed).toBe(renderTokensCss());
  });

  it("converts every color to OKLCH and back to the exact same hex", () => {
    const hexes = [
      ...COLOR_TOKEN_NAMES.flatMap((name) => [LIGHT_THEME[name], DARK_THEME[name]]),
      ...CATEGORY_COLORS,
    ];
    for (const hex of hexes) {
      expect(fromOklchCss(toOklchCss(hex)).toUpperCase()).toBe(hex.toUpperCase());
    }
  });
});
