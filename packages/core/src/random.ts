// SPDX-License-Identifier: AGPL-3.0-only
import { InvariantViolationError } from "./invariant-violation-error";

/**
 * A source of uniformly distributed pseudo-random numbers. Simulations receive one as a parameter, and
 * never call `Math.random()`, so the same seed always reproduces the same result.
 */
export type RandomSource = {
  /** Next value in `[0, 1)`. */
  nextFloat(): number;
};

/**
 * Creates a deterministic {@link RandomSource} from an integer seed, using the xoshiro128** generator
 * with its state expanded from the seed by splitmix32. It's fast with good statistical quality, which
 * is right for Monte Carlo projections. It's **not** cryptographically secure.
 *
 * @throws InvariantViolationError `invalid_seed` if `seed` isn't a safe integer.
 */
export function createSeededRandom(seed: number): RandomSource {
  if (!Number.isSafeInteger(seed)) {
    throw new InvariantViolationError("invalid_seed", `Seed must be a safe integer, got ${seed}`);
  }

  let splitmixState = seed >>> 0;
  const nextSplitmix = (): number => {
    splitmixState = (splitmixState + 0x9e3779b9) >>> 0;
    let z = splitmixState;
    z = Math.imul(z ^ (z >>> 16), 0x85ebca6b) >>> 0;
    z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35) >>> 0;
    return (z ^ (z >>> 16)) >>> 0;
  };

  let s0 = nextSplitmix();
  let s1 = nextSplitmix();
  let s2 = nextSplitmix();
  let s3 = nextSplitmix();

  const rotateLeft = (value: number, bits: number): number =>
    ((value << bits) | (value >>> (32 - bits))) >>> 0;

  return {
    nextFloat(): number {
      const output = Math.imul(rotateLeft(Math.imul(s1, 5) >>> 0, 7), 9) >>> 0;
      const t = (s1 << 9) >>> 0;
      s2 = (s2 ^ s0) >>> 0;
      s3 = (s3 ^ s1) >>> 0;
      s1 = (s1 ^ s2) >>> 0;
      s0 = (s0 ^ s3) >>> 0;
      s2 = (s2 ^ t) >>> 0;
      s3 = rotateLeft(s3, 11);
      return output / 0x1_0000_0000;
    },
  };
}

/** A number from the normal distribution with mean 0 and deviation 1 (Box–Muller). */
export function drawNormal(random: RandomSource): number {
  // 1 − x is never zero, whose logarithm doesn't exist.
  const distance = Math.sqrt(-2 * Math.log(1 - random.nextFloat()));
  return distance * Math.cos(2 * Math.PI * random.nextFloat());
}
