// SPDX-License-Identifier: AGPL-3.0-only
import {
  calculateHouseholdFraction,
  Decimal,
  err,
  ok,
  SHARE_TYPES,
  type OwnershipShare,
  type Result,
} from "@tego/core";

import { type AppError } from "../../server/domain-error-mapping";
import { groupBy } from "../../server/group-by";
import { type TenantContext } from "../../server/tenant-context";
import { type AccountOwner, type OwnerRepository } from "./owner-repository";
import { type AddAccountOwnerInput, type RemoveAccountOwnerInput } from "./owner-schemas";

/** Adds a co-owner to one of the household's accounts. */
export async function addAccountOwner(
  context: TenantContext,
  input: AddAccountOwnerInput,
  owners: OwnerRepository,
): Promise<Result<void, AppError>> {
  const outcome = await owners.addOwner(context.tenantId, input.accountId, input);
  switch (outcome) {
    case "added":
      return ok(undefined);
    case "account_not_found":
      return err({ code: "account_not_found" });
    case "member_not_found":
      return err({ code: "not_found" });
    case "already_added":
      return err({ code: "owner_already_added" });
  }
}

/** Removes an owner. An account always keeps at least one household member. */
export async function removeAccountOwner(
  context: TenantContext,
  input: RemoveAccountOwnerInput,
  owners: OwnerRepository,
): Promise<Result<void, AppError>> {
  const outcome = await owners.removeOwner(context.tenantId, input.accountId, input.accountOwnerId);
  return outcome === "removed" ? ok(undefined) : err({ code: outcome });
}

/** An owner's share in the form core works with. */
export function toOwnershipShare(owner: AccountOwner): OwnershipShare {
  const shareType = SHARE_TYPES.find((candidate) => candidate === owner.shareType);
  if (shareType === undefined) throw new Error(`Unknown share type "${owner.shareType}"`);
  return {
    isHouseholdMember: owner.householdMemberId !== null,
    shareType,
    shareValue: owner.shareValue === null ? undefined : new Decimal(owner.shareValue),
  };
}

/** The household's part of each account, by account id (ADR-0027). */
export function calculateHouseholdFractionByAccount(
  owners: readonly AccountOwner[],
): ReadonlyMap<string, Decimal> {
  const byAccount = groupBy(owners, ({ accountId }) => accountId);
  return new Map(
    [...byAccount].map(([id, group]) => [id, calculateHouseholdFraction(group.map(toOwnershipShare))]),
  );
}
