// SPDX-License-Identifier: AGPL-3.0-only
import { err, ok, type Result, type TenantId } from "@tego/core";
import { type Database } from "@tego/db";

import { confirmPassword } from "../../server/auth/confirm-password";
import { type Auth } from "../../server/auth/create-auth";
import { type AppError } from "../../server/domain-error-mapping";
import { type TenantContext } from "../../server/tenant-context";
import { createHouseholdRepository, type Household, type HouseholdRepository } from "./household-repository";

/** The caller's current household. Any member may read it. */
export async function getCurrentHousehold(
  context: TenantContext,
  households: HouseholdRepository,
): Promise<Result<Household, AppError>> {
  const household = await households.findHousehold(context.tenantId);
  return household === undefined ? err({ code: "no_active_tenant" }) : ok(household);
}

/**
 * The open household, for people who have to tell it apart: with more than one of their own, every screen names
 * it. `undefined` for everyone else, and in the example, which has its own notice.
 */
export async function findHouseholdToName(
  context: TenantContext,
  households: HouseholdRepository,
): Promise<Household | undefined> {
  const own = (await households.listHouseholds(context.userId)).filter(({ isExample }) => !isExample);
  return own.length < 2 ? undefined : own.find(({ tenantId }) => tenantId === context.tenantId);
}

/** Opens one of the person's households in this session, and from now on when they sign in. */
export async function openHousehold(
  context: TenantContext,
  tenantId: TenantId,
  dependencies: {
    readonly auth: Auth;
    readonly households: HouseholdRepository;
    readonly headers: Headers;
  },
): Promise<Result<undefined, AppError>> {
  const { auth, households, headers } = dependencies;
  const role = await households.findMemberRole(tenantId, context.userId);
  if (role === undefined) return err({ code: "not_found" });
  await households.recordOpened(tenantId, context.userId);
  // The library checks the membership again, and so does every later request.
  await auth.api.setActiveOrganization({ body: { organizationId: tenantId }, headers });
  return ok(undefined);
}

/** Deletes one of the person's households for good, after they type its name and their password. */
export async function deleteHousehold(
  context: TenantContext,
  input: { readonly tenantId: TenantId; readonly name: string; readonly password: string },
  dependencies: { readonly auth: Auth; readonly db: Database; readonly headers: Headers },
): Promise<Result<undefined, AppError>> {
  const { auth, db, headers } = dependencies;
  const households = createHouseholdRepository(db);
  const role = await households.findMemberRole(input.tenantId, context.userId);
  const household = await households.findHousehold(input.tenantId);
  if (role === undefined || household === undefined) return err({ code: "not_found" });
  // Before the password, so a typing mistake here doesn't use up an attempt.
  if (toComparableName(input.name) !== toComparableName(household.name)) {
    return err({ code: "household_name_mismatch" });
  }
  const confirmed = await confirmPassword(
    { userId: context.userId, password: input.password, headers },
    { auth, db },
  );
  if (!confirmed.ok) return confirmed;
  return households.deleteHousehold(input.tenantId, context.userId);
}

/** A name as a page shows it: repeated spaces, and how accents are encoded, can't be seen. */
function toComparableName(name: string): string {
  return name.normalize("NFC").trim().replace(/\s+/g, " ");
}
