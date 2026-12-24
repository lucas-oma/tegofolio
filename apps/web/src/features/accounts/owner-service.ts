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

/** The household's part of each account, by account id (ADR-0027). */
export function calculateHouseholdFractionByAccount(
  owners: readonly AccountOwner[],
): ReadonlyMap<string, Decimal> {
  const sharesByAccount = new Map<string, OwnershipShare[]>();
  for (const { accountId, householdMemberId, shareType, shareValue } of owners) {
    const knownType = SHARE_TYPES.find((candidate) => candidate === shareType);
    if (knownType === undefined) throw new Error(`Unknown share type "${shareType}"`);
    const share: OwnershipShare = {
      isHouseholdMember: householdMemberId !== null,
      shareType: knownType,
      shareValue: shareValue === null ? undefined : new Decimal(shareValue),
    };
    sharesByAccount.set(accountId, [...(sharesByAccount.get(accountId) ?? []), share]);
  }
  return new Map([...sharesByAccount].map(([id, shares]) => [id, calculateHouseholdFraction(shares)]));
}
