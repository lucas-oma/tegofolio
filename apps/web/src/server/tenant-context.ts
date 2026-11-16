// SPDX-License-Identifier: AGPL-3.0-only
import { err, ok, parseEntityId, type Result, type TenantId } from "@tego/core";

import { type HouseholdRepository, type HouseholdRole } from "../features/households/household-repository";
import { type Auth } from "./auth/create-auth";
import { type AppError } from "./domain-error-mapping";

/** Who is calling, and for which household. Every service receives one. */
export type TenantContext = {
  readonly userId: string;
  readonly userName: string;
  readonly tenantId: TenantId;
  readonly role: HouseholdRole;
};

/**
 * Resolves the caller's session and active household, and verifies that the user really belongs to it.
 * Membership is checked against the database on every call; the session alone is never trusted for
 * authorization (ADR-0008).
 */
export async function resolveTenantContext(options: {
  readonly auth: Auth;
  readonly households: HouseholdRepository;
  readonly headers: Headers;
}): Promise<Result<TenantContext, AppError>> {
  const session = await options.auth.api.getSession({ headers: options.headers });
  if (session === null) {
    return err({ code: "unauthenticated" });
  }
  // A session may not name a household yet (e.g. the one created by sign-up, which starts before the
  // household exists); it then falls back to the user's default household. Membership is checked below
  // either way.
  const activeTenant =
    session.session.activeOrganizationId ?? (await options.households.findDefaultTenantId(session.user.id));
  const parsedTenantId = activeTenant === undefined ? undefined : parseEntityId("tenant", activeTenant);
  if (!parsedTenantId?.ok) {
    return err({ code: "no_active_tenant" });
  }
  const role = await options.households.findMemberRole(parsedTenantId.value, session.user.id);
  if (role === undefined) {
    return err({ code: "forbidden" });
  }
  return ok({ userId: session.user.id, userName: session.user.name, tenantId: parsedTenantId.value, role });
}
