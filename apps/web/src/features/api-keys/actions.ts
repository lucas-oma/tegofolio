// SPDX-License-Identifier: AGPL-3.0-only
"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";

import { type ActionResult } from "../../server/action-result";
import { getAuth } from "../../server/auth/get-auth";
import { getDatabase } from "../../server/database";
import { type AppErrorCode } from "../../server/domain-error-mapping";
import { getRequestTenantContext } from "../../server/request-tenant-context";
import { createApiKeyRepository } from "./api-key-repository";
import { createApiKeyInputSchema } from "./api-key-schemas";
import { createApiKey, deleteApiKey } from "./api-key-service";

export type CreateApiKeyResult =
  { readonly ok: true; readonly key: string } | { readonly ok: false; readonly code: AppErrorCode };

/** Creates a key for the household that's open. Its only appearance is in this answer. */
export async function createApiKeyAction(formData: FormData): Promise<CreateApiKeyResult> {
  const context = await getRequestTenantContext();
  if (!context.ok) return { ok: false, code: context.error.code };
  const input = createApiKeyInputSchema.safeParse({
    name: formData.get("name"),
    lifetimeDays: formData.get("lifetimeDays"),
    access: formData.get("access"),
    password: formData.get("password"),
  });
  if (!input.success) return { ok: false, code: "invalid_request" };
  const created = await createApiKey(context.value, input.data, {
    auth: getAuth(),
    db: getDatabase(),
    headers: await headers(),
  });
  if (!created.ok) return { ok: false, code: created.error.code };
  revalidatePath("/", "layout");
  return { ok: true, key: created.value.key };
}

/** Deletes a key; programs that use it lose access at once. */
export async function deleteApiKeyAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const context = await getRequestTenantContext();
  if (!context.ok) return { ok: false, code: context.error.code };
  const id = z.string().min(1).max(100).safeParse(formData.get("id"));
  if (!id.success) return { ok: false, code: "invalid_request" };
  const deleted = await deleteApiKey(context.value, id.data, createApiKeyRepository(getDatabase()));
  if (!deleted.ok) return { ok: false, code: deleted.error.code };
  revalidatePath("/", "layout");
  return { ok: true };
}
