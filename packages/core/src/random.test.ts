// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from "vitest";

import { createSeededRandom, drawNormal } from "./random";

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
    let lowest = Infinity;
    let highest = -Infinity;
    for (let index = 0; index < sampleCount; index += 1) {
      const value = random.nextFloat();
      lowest = Math.min(lowest, value);
      highest = Math.max(highest, value);
      total += value;
    }
    expect(lowest).toBeGreaterThanOrEqual(0);
    expect(highest).toBeLessThan(1);
    expect(total / sampleCount).toBeCloseTo(0.5, 2);
  });

  it("rejects non-integer seeds", () => {
    expect(() => createSeededRandom(1.5)).toThrow();
  });
});

describe("drawNormal", () => {
  it("has mean 0, deviation 1, and 68% of its numbers within one deviation", () => {
    const random = createSeededRandom(1);
    const values = Array.from({ length: 500_000 }, () => drawNormal(random));
    const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
    const variance = values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length;
    expect(mean).toBeCloseTo(0, 1);
    expect(variance).toBeCloseTo(1, 1);
    expect(values.filter((value) => Math.abs(value) < 1).length / values.length).toBeCloseTo(0.683, 2);
  });
});
