// SPDX-License-Identifier: AGPL-3.0-only
import "server-only";

import { type Result } from "@tego/core";
import { headers } from "next/headers";

import { createHouseholdRepository } from "../features/households/household-repository";
import { getAuth } from "./auth/get-auth";
import { getDatabase } from "./database";
import { type AppError } from "./domain-error-mapping";
import { resolveTenantContext, type TenantContext } from "./tenant-context";

/** The tenant context of the current request (pages and server actions). */
export async function getRequestTenantContext(): Promise<Result<TenantContext, AppError>> {
  return resolveTenantContext({
    auth: getAuth(),
    households: createHouseholdRepository(getDatabase()),
    headers: await headers(),
  });
}
