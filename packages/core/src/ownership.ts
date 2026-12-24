// SPDX-License-Identifier: AGPL-3.0-only
import { Decimal } from "./decimal";
import { InvariantViolationError } from "./invariant-violation-error";
import { type ShareType } from "./ledger-vocabulary";

/** An owner of an account and how their share is expressed. */
export type OwnershipShare = {
  /** `false` for someone outside the household, known only by name. */
  readonly isHouseholdMember: boolean;
  readonly shareType: ShareType;
  /** Required unless `shareType` is `equal`. */
  readonly shareValue?: Decimal | undefined;
};

/**
 * The part of an account that belongs to the household, from 0 to 1. Shares are weighed against each other,
 * so all of an account's owners must use the same share type.
 *
 * @throws InvariantViolationError `invalid_ownership_shares`.
 */
export function calculateHouseholdFraction(owners: readonly OwnershipShare[]): Decimal {
  const zero = new Decimal(0);
  let household = zero;
  let whole = zero;
  for (const { isHouseholdMember, shareType, shareValue } of owners) {
    const weight = shareType === "equal" ? new Decimal(1) : shareValue;
    if (weight?.isPositive() !== true || shareType !== owners[0]?.shareType) {
      throw new InvariantViolationError("invalid_ownership_shares", "Account shares are missing or mixed");
    }
    whole = whole.plus(weight);
    if (isHouseholdMember) household = household.plus(weight);
  }
  if (whole.isZero()) {
    throw new InvariantViolationError("invalid_ownership_shares", "An account needs at least one owner");
  }
  return household.dividedBy(whole);
}
