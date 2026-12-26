// SPDX-License-Identifier: AGPL-3.0-only
import { err, ok, type Result, type TenantId } from "@tego/core";
import { type Database } from "@tego/db";
import { findDemoHousehold } from "@tego/jurisdictions-loader/demo";

import { type AppError } from "../../server/domain-error-mapping";
import { type TenantContext } from "../../server/tenant-context";
import { createExampleRepository, type ExampleRepository } from "./example-repository";
import { loadExample, type ExampleOptions } from "./load-example";

/**
 * The person's example household, created and filled the first time (ADR-0032). The household open now is never
 * touched. If filling it fails, nothing is left behind.
 */
export async function openExample(
  context: TenantContext,
  options: ExampleOptions,
  db: Database,
): Promise<Result<{ readonly tenantId: TenantId }, AppError>> {
  const examples = createExampleRepository(db);
  const { userId, userName } = context;
  const existing = await examples.findExample(userId);
  if (existing !== undefined) return ok({ tenantId: existing });
  const demo = findDemoHousehold(options.jurisdictionCode);
  if (demo === undefined) return err({ code: "not_found" });

  const name = demo.householdName[options.language] ?? options.jurisdictionCode;
  const tenantId = await examples.createExample(userId, { name, ownerName: userName });
  if (tenantId === undefined) {
    const created = await examples.findExample(userId);
    return created === undefined ? err({ code: "not_found" }) : ok({ tenantId: created });
  }
  try {
    await loadExample(db, { userId, userName, tenantId, role: "owner" }, demo, options);
  } catch (error) {
    await examples.deleteExample(tenantId, userId);
    throw error;
  }
  return ok({ tenantId });
}

/** Deletes the person's example household for good. */
export async function deleteExample(
  context: TenantContext,
  examples: ExampleRepository,
): Promise<Result<void, AppError>> {
  const tenantId = await examples.findExample(context.userId);
  const isDeleted = tenantId !== undefined && (await examples.deleteExample(tenantId, context.userId));
  return isDeleted ? ok(undefined) : err({ code: "not_found" });
}
