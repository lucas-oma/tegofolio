// SPDX-License-Identifier: AGPL-3.0-only
import { type Result } from "@tego/core";
import { type Database } from "@tego/db";

import { type AppError } from "../domain-error-mapping";

/** Undoes the transaction when the work failed in an expected way. */
class ExpectedFailure extends Error {
  constructor(readonly error: AppError) {
    super(error.code);
  }
}

/** Runs `work` in one transaction: if it returns an error, nothing it wrote stays. */
export async function runInTransaction<T>(
  db: Database,
  work: (transaction: Database) => Promise<Result<T, AppError>>,
): Promise<Result<T, AppError>> {
  try {
    return await db.transaction(async (transaction) => {
      const result = await work(transaction);
      if (!result.ok) throw new ExpectedFailure(result.error);
      return result;
    });
  } catch (error) {
    if (error instanceof ExpectedFailure) return { ok: false, error: error.error };
    throw error;
  }
}
