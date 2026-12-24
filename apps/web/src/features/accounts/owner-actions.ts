// SPDX-License-Identifier: AGPL-3.0-only
"use server";

import { revalidatePath } from "next/cache";

import { type ActionResult } from "../../server/action-result";
import { getDatabase } from "../../server/database";
import { getRequestTenantContext } from "../../server/request-tenant-context";
import { createOwnerRepository } from "./owner-repository";
import { addAccountOwnerInputSchema, removeAccountOwnerInputSchema } from "./owner-schemas";
import { addAccountOwner, removeAccountOwner } from "./owner-service";

/** Adds a co-owner. The picker sends `new_member`, `external`, or an existing member's id. */
export async function addAccountOwnerAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const context = await getRequestTenantContext();
  if (!context.ok) return { ok: false, code: context.error.code };
  const who = formData.get("who");
  const isNamed = who === "new_member" || who === "external";
  const input = addAccountOwnerInputSchema.safeParse({
    accountId: formData.get("accountId"),
    ...(isNamed
      ? { kind: who, name: formData.get("ownerName") }
      : { kind: "member", householdMemberId: who }),
  });
  if (!input.success) return { ok: false, code: "invalid_request" };
  const added = await addAccountOwner(context.value, input.data, createOwnerRepository(getDatabase()));
  if (!added.ok) return { ok: false, code: added.error.code };
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Removes a co-owner from an account. */
export async function removeAccountOwnerAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const context = await getRequestTenantContext();
  if (!context.ok) return { ok: false, code: context.error.code };
  const input = removeAccountOwnerInputSchema.safeParse({
    accountId: formData.get("accountId"),
    accountOwnerId: formData.get("accountOwnerId"),
  });
  if (!input.success) return { ok: false, code: "invalid_request" };
  const removed = await removeAccountOwner(context.value, input.data, createOwnerRepository(getDatabase()));
  if (!removed.ok) return { ok: false, code: removed.error.code };
  revalidatePath("/", "layout");
  return { ok: true };
}
