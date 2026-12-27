// SPDX-License-Identifier: AGPL-3.0-only
import "server-only";

import { type Result } from "@tego/core";
import { type Database } from "@tego/db";
import { type NextRequest, type NextResponse } from "next/server";
import { v7 as uuidv7 } from "uuid";

import { createHouseholdRepository } from "../../features/households/household-repository";
import { getAuth } from "../auth/get-auth";
import { getDatabase } from "../database";
import { type AppError } from "../domain-error-mapping";
import { type TenantContext } from "../tenant-context";
import { respondWithError, respondWithJson } from "./api-response";
import { resolveApiContext } from "./resolve-api-context";

/** Answers a public API request for one household: who is calling, then `load`, then JSON or the error. */
export async function handleApiRequest(
  request: NextRequest,
  load: (context: TenantContext, db: Database) => Promise<Result<unknown, AppError>>,
): Promise<NextResponse> {
  const requestId = uuidv7();
  const db = getDatabase();
  const context = await resolveApiContext({
    auth: getAuth(),
    households: createHouseholdRepository(db),
    headers: request.headers,
  });
  if (!context.ok) return respondWithError(context.error, requestId);
  const result = await load(context.value, db);
  return result.ok ? respondWithJson(result.value, requestId) : respondWithError(result.error, requestId);
}
