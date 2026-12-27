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
import { readJsonBody } from "./read-json-body";
import { resolveApiReader, resolveApiWriter, type ApiWriterContext } from "./resolve-api-context";
import { runInTransaction } from "./run-in-transaction";

/** Answers a public API request to read one household: who is calling, then `load`, then JSON or the error. */
export async function handleApiRequest(
  request: NextRequest,
  load: (context: TenantContext, db: Database) => Promise<Result<unknown, AppError>>,
): Promise<NextResponse> {
  const requestId = uuidv7();
  const db = getDatabase();
  const context = await resolveApiReader({
    auth: getAuth(),
    households: createHouseholdRepository(db),
    headers: request.headers,
  });
  if (!context.ok) return respondWithError(context.error, requestId);
  const result = await load(context.value, db);
  return result.ok ? respondWithJson(result.value, requestId) : respondWithError(result.error, requestId);
}

/**
 * Answers a public API request that writes: a key allowed to, then its JSON, then `write` in one transaction,
 * so either everything is recorded, its audit line included, or nothing.
 */
export async function handleApiWrite(
  request: NextRequest,
  write: (context: ApiWriterContext, body: unknown, db: Database) => Promise<Result<unknown, AppError>>,
): Promise<NextResponse> {
  const requestId = uuidv7();
  const db = getDatabase();
  const context = await resolveApiWriter({
    auth: getAuth(),
    households: createHouseholdRepository(db),
    headers: request.headers,
  });
  if (!context.ok) return respondWithError(context.error, requestId);
  const body = await readJsonBody(request);
  if (!body.ok) return respondWithError(body.error, requestId);
  const result = await runInTransaction(db, (transaction) => write(context.value, body.value, transaction));
  return result.ok ? respondWithJson(result.value, requestId) : respondWithError(result.error, requestId);
}
