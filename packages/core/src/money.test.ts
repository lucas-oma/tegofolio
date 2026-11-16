// SPDX-License-Identifier: AGPL-3.0-only
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import { parseCurrencyCode, type CurrencyCode } from "./currency";
import { Decimal } from "./decimal";
import { InvariantViolationError } from "./invariant-violation-error";
import {
  addMoney,
  compareMoney,
  createMoney,
  isNegativeMoney,
  isZeroMoney,
  multiplyMoney,
  negateMoney,
  roundMoney,
  subtractMoney,
  sumMoney,
} from "./money";

function currency(code: string): CurrencyCode {
  const parsed = parseCurrencyCode(code);
  if (!parsed.ok) throw new Error(`bad test currency ${code}`);
  return parsed.value;
}

const USD = currency("USD");
const PYG = currency("PYG");
const BHD = currency("BHD");

/** Arbitrary decimal amount with up to 10 fractional digits, like `numeric(28, 10)`. */
const amountArbitrary = fc
  .tuple(fc.bigInt({ min: -(10n ** 17n), max: 10n ** 17n }), fc.integer({ min: 0, max: 10 }))
  .map(([units, scale]) => new Decimal(units.toString()).dividedBy(new Decimal(10).pow(scale)));

describe("createMoney", () => {
  it("keeps the exact decimal amount and the currency", () => {
    const money = createMoney("1234.5678901234", USD);
    expect(money.amount.toString()).toBe("1234.5678901234");
    expect(money.currency).toBe("USD");
  });

  it("rejects non-finite amounts", () => {
    expect(() => createMoney(new Decimal(Infinity), USD)).toThrow(InvariantViolationError);
    expect(() => createMoney(new Decimal(NaN), USD)).toThrow(InvariantViolationError);
  });

  it("avoids binary floating-point error", () => {
    const sum = addMoney(createMoney("0.1", USD), createMoney("0.2", USD));
    expect(sum.amount.equals("0.3")).toBe(true);
  });
});

describe("arithmetic", () => {
  it("rejects mixing currencies", () => {
    const error = (() => {
      try {
        addMoney(createMoney("1", USD), createMoney("1", PYG));
        return undefined;
      } catch (thrown: unknown) {
        return thrown;
      }
    })();
    expect(error).toBeInstanceOf(InvariantViolationError);
    expect(error).toMatchObject({ code: "currency_mismatch" });
    expect(() => subtractMoney(createMoney("1", USD), createMoney("1", PYG))).toThrow(
      InvariantViolationError,
    );
    expect(() => compareMoney(createMoney("1", USD), createMoney("1", PYG))).toThrow(InvariantViolationError);
  });

  it("adds, subtracts, negates and multiplies exactly", () => {
    const a = createMoney("100.25", USD);
    const b = createMoney("0.75", USD);
    expect(addMoney(a, b).amount.toString()).toBe("101");
    expect(subtractMoney(a, b).amount.toString()).toBe("99.5");
    expect(negateMoney(a).amount.toString()).toBe("-100.25");
    expect(multiplyMoney(a, new Decimal("0.095")).amount.toString()).toBe("9.52375");
  });

  it("sums a list, and returns zero in the given currency for an empty list", () => {
    const total = sumMoney([createMoney("1", PYG), createMoney("2", PYG), createMoney("3", PYG)], PYG);
    expect(total.amount.toString()).toBe("6");
    expect(isZeroMoney(sumMoney([], PYG))).toBe(true);
    expect(() => sumMoney([createMoney("1", USD)], PYG)).toThrow(InvariantViolationError);
  });

  it("compares and classifies amounts", () => {
    expect(compareMoney(createMoney("1", USD), createMoney("2", USD))).toBe(-1);
    expect(compareMoney(createMoney("2", USD), createMoney("2.00", USD))).toBe(0);
    expect(compareMoney(createMoney("3", USD), createMoney("2", USD))).toBe(1);
    expect(isNegativeMoney(createMoney("-0.01", USD))).toBe(true);
    expect(isNegativeMoney(createMoney("0", USD))).toBe(false);
    expect(isZeroMoney(createMoney("-0", USD))).toBe(true);
  });

  it("is associative and commutative for addition (property)", () => {
    fc.assert(
      fc.property(amountArbitrary, amountArbitrary, amountArbitrary, (x, y, z) => {
        const [a, b, c] = [createMoney(x, USD), createMoney(y, USD), createMoney(z, USD)];
        const left = addMoney(addMoney(a, b), c);
        const right = addMoney(a, addMoney(b, c));
        expect(left.amount.equals(right.amount)).toBe(true);
        expect(addMoney(a, b).amount.equals(addMoney(b, a).amount)).toBe(true);
      }),
    );
  });

  it("subtracting what was added returns the original amount (property)", () => {
    fc.assert(
      fc.property(amountArbitrary, amountArbitrary, (x, y) => {
        const a = createMoney(x, USD);
        const b = createMoney(y, USD);
        expect(subtractMoney(addMoney(a, b), b).amount.equals(a.amount)).toBe(true);
      }),
    );
  });
});

describe("roundMoney", () => {
  it("rounds to the currency's minor units with banker's rounding by default", () => {
    expect(roundMoney(createMoney("2.345", USD)).amount.toString()).toBe("2.34");
    expect(roundMoney(createMoney("2.355", USD)).amount.toString()).toBe("2.36");
    expect(roundMoney(createMoney("2500.5", PYG)).amount.toString()).toBe("2500");
    expect(roundMoney(createMoney("2501.5", PYG)).amount.toString()).toBe("2502");
    expect(roundMoney(createMoney("1.23456", BHD)).amount.toString()).toBe("1.235");
  });

  it("supports an explicit rounding mode", () => {
    expect(roundMoney(createMoney("2.345", USD), { mode: "half_up" }).amount.toString()).toBe("2.35");
    expect(roundMoney(createMoney("2.349", USD), { mode: "down" }).amount.toString()).toBe("2.34");
    expect(roundMoney(createMoney("-2.349", USD), { mode: "down" }).amount.toString()).toBe("-2.34");
    expect(roundMoney(createMoney("2.341", USD), { mode: "up" }).amount.toString()).toBe("2.35");
    expect(roundMoney(createMoney("-2.345", USD), { mode: "half_up" }).amount.toString()).toBe("-2.35");
  });

  it("is idempotent (property)", () => {
    fc.assert(
      fc.property(amountArbitrary, fc.constantFrom(USD, PYG, BHD), (x, code) => {
        const once = roundMoney(createMoney(x, code));
        const twice = roundMoney(once);
        expect(twice.amount.equals(once.amount)).toBe(true);
        expect(once.amount.decimalPlaces()).toBeLessThanOrEqual(code === PYG ? 0 : code === USD ? 2 : 3);
      }),
    );
  });
});
