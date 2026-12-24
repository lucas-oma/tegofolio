// SPDX-License-Identifier: AGPL-3.0-only
"use server";

import { revalidatePath } from "next/cache";

import { type ActionResult } from "../../server/action-result";
import { getDatabase } from "../../server/database";
import { getRequestTenantContext } from "../../server/request-tenant-context";
import { createInstitutionRepository } from "../institutions/institution-repository";
import { createCoverageDetailRepository } from "./coverage-detail-repository";
import { setDepositorExclusionsInputSchema, setDepositPurposeInputSchema } from "./coverage-detail-schemas";
import { setDepositorExclusions, setDepositPurpose } from "./coverage-detail-service";

/** Saves what a deposit is for; an empty choice clears it. */
export async function setDepositPurposeAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const context = await getRequestTenantContext();
  if (!context.ok) return { ok: false, code: context.error.code };
  const purpose = formData.get("depositPurpose");
  const input = setDepositPurposeInputSchema.safeParse({
    positionId: formData.get("positionId"),
    depositPurpose: purpose === "" ? null : purpose,
  });
  if (!input.success) return { ok: false, code: "invalid_request" };
  const saved = await setDepositPurpose(
    context.value,
    input.data,
    createCoverageDetailRepository(getDatabase()),
  );
  if (!saved.ok) return { ok: false, code: saved.error.code };
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Saves a member's links with an institution (the checked ones replace the previous ones). */
export async function setDepositorExclusionsAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const context = await getRequestTenantContext();
  if (!context.ok) return { ok: false, code: context.error.code };
  const input = setDepositorExclusionsInputSchema.safeParse({
    householdMemberId: formData.get("householdMemberId"),
    institutionId: formData.get("institutionId"),
    exclusions: formData.getAll("exclusion"),
  });
  if (!input.success) return { ok: false, code: "invalid_request" };
  const db = getDatabase();
  const saved = await setDepositorExclusions(context.value, input.data, {
    coverageDetails: createCoverageDetailRepository(db),
    institutions: createInstitutionRepository(db),
  });
  if (!saved.ok) return { ok: false, code: saved.error.code };
  revalidatePath("/", "layout");
  return { ok: true };
}
