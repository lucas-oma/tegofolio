// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from "vitest";

import { calculateContrastRatio, MINIMUM_CONTRAST_BY_USE } from "./contrast";
import { CONTRAST_PAIRS, DARK_THEME, LIGHT_THEME } from "./tokens";

describe("calculateContrastRatio", () => {
  it("matches known WCAG values", () => {
    expect(calculateContrastRatio("#000000", "#FFFFFF")).toBeCloseTo(21, 5);
    expect(calculateContrastRatio("#FFFFFF", "#FFFFFF")).toBeCloseTo(1, 5);
    expect(calculateContrastRatio("#777777", "#FFFFFF")).toBeCloseTo(4.48, 2);
  });
});

describe("design tokens", () => {
  for (const [themeName, theme] of [
    ["light", LIGHT_THEME],
    ["dark", DARK_THEME],
  ] as const) {
    it(`every allowed pair meets WCAG 2.2 AA in the ${themeName} theme`, () => {
      const failures = CONTRAST_PAIRS.flatMap(({ foreground, background, use }) => {
        const ratio = calculateContrastRatio(theme[foreground], theme[background]);
        const minimum = MINIMUM_CONTRAST_BY_USE[use];
        return ratio >= minimum ? [] : [`${foreground} on ${background}: ${ratio.toFixed(2)} < ${minimum}`];
      });
      expect(failures).toEqual([]);
    });
  }
});
