// SPDX-License-Identifier: AGPL-3.0-only
"use server";

import { revalidatePath } from "next/cache";

import { getServerEnv } from "../../env";
import { type ActionResult } from "../../server/action-result";
import { getBusinessDate } from "../../server/business-date";
import { getDatabase } from "../../server/database";
import { getRequestTenantContext } from "../../server/request-tenant-context";
import { createInstitutionRepository } from "../institutions/institution-repository";
import { createCoverageDetailRepository } from "./coverage-detail-repository";
import {
  setDepositorExclusionsInputSchema,
  setDepositPurposeInputSchema,
  setOwnershipCategoryInputSchema,
  setSecondaryMarketAcquisitionInputSchema,
} from "./coverage-detail-schemas";
import {
  setDepositorExclusions,
  setDepositPurpose,
  setSecondaryMarketAcquisition,
} from "./coverage-detail-service";
import { setOwnershipCategory } from "./coverage-service";
import { createCoverageDependencies } from "./create-coverage-dependencies";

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

/** Saves whether a time deposit was bought from another holder. */
export async function setSecondaryMarketAcquisitionAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const context = await getRequestTenantContext();
  if (!context.ok) return { ok: false, code: context.error.code };
  const input = setSecondaryMarketAcquisitionInputSchema.safeParse({
    positionId: formData.get("positionId"),
    isSecondaryMarketAcquisition: formData.get("isSecondaryMarketAcquisition") === "on",
  });
  if (!input.success) return { ok: false, code: "invalid_request" };
  const saved = await setSecondaryMarketAcquisition(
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

/** Saves an account's ownership category; an empty choice clears it. */
export async function setOwnershipCategoryAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const context = await getRequestTenantContext();
  if (!context.ok) return { ok: false, code: context.error.code };
  const category = formData.get("ownershipCategory");
  const input = setOwnershipCategoryInputSchema.safeParse({
    accountId: formData.get("accountId"),
    ownershipCategory: category === "" ? null : category,
  });
  if (!input.success) return { ok: false, code: "invalid_request" };
  const asOf = getBusinessDate({ now: new Date(), timeZone: getServerEnv().BUSINESS_TIME_ZONE });
  const saved = await setOwnershipCategory(
    context.value,
    input.data,
    createCoverageDependencies(getDatabase(), asOf),
  );
  if (!saved.ok) return { ok: false, code: saved.error.code };
  revalidatePath("/", "layout");
  return { ok: true };
}
