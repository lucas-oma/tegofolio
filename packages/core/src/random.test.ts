// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from "vitest";

import { createSeededRandom } from "./random";

describe("createSeededRandom", () => {
  it("produces the same sequence for the same seed", () => {
    const a = createSeededRandom(42);
    const b = createSeededRandom(42);
    const sequenceA = Array.from({ length: 5 }, () => a.nextFloat());
    const sequenceB = Array.from({ length: 5 }, () => b.nextFloat());
    expect(sequenceA).toEqual(sequenceB);
  });

  it("produces different sequences for different seeds", () => {
    expect(createSeededRandom(1).nextFloat()).not.toBe(createSeededRandom(2).nextFloat());
  });

  it("stays in [0, 1) and is roughly uniform", () => {
    const random = createSeededRandom(7);
    const sampleCount = 100_000;
    let total = 0;
    for (let index = 0; index < sampleCount; index += 1) {
      const value = random.nextFloat();
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
      total += value;
    }
    expect(total / sampleCount).toBeCloseTo(0.5, 2);
  });

  it("rejects non-integer seeds", () => {
    expect(() => createSeededRandom(1.5)).toThrow();
  });
});
