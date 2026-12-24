// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from "vitest";

import { Decimal } from "./decimal";
import { InvariantViolationError } from "./invariant-violation-error";
import { calculateHouseholdFraction, type OwnershipShare } from "./ownership";

const equal = (isHouseholdMember: boolean): OwnershipShare => ({ isHouseholdMember, shareType: "equal" });
const percent = (isHouseholdMember: boolean, value: string): OwnershipShare => ({
  isHouseholdMember,
  shareType: "percent",
  shareValue: new Decimal(value),
});

describe("calculateHouseholdFraction", () => {
  it("counts the members' part of equal shares", () => {
    expect(calculateHouseholdFraction([equal(true)]).toString()).toBe("1");
    expect(calculateHouseholdFraction([equal(true), equal(true)]).toString()).toBe("1");
    expect(calculateHouseholdFraction([equal(true), equal(false)]).toString()).toBe("0.5");
    expect(
      calculateHouseholdFraction([equal(true), equal(false), equal(false), equal(false)]).toString(),
    ).toBe("0.25");
  });

  it("weighs explicit shares", () => {
    expect(calculateHouseholdFraction([percent(true, "70"), percent(false, "30")]).toString()).toBe("0.7");
  });

  it("rejects no owners, missing values and mixed share types", () => {
    for (const owners of [
      [],
      [{ isHouseholdMember: true, shareType: "percent" as const }],
      [equal(true), percent(false, "30")],
    ]) {
      expect(() => calculateHouseholdFraction(owners)).toThrow(InvariantViolationError);
    }
  });
});
