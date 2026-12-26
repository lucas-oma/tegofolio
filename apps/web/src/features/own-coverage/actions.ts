// SPDX-License-Identifier: AGPL-3.0-only
"use server";

import { revalidatePath } from "next/cache";

import { redirect } from "../../i18n/navigation";
import { parseLocalizedDecimal } from "../../i18n/parse-localized-decimal";
import { type ActionResult } from "../../server/action-result";
import { getDatabase } from "../../server/database";
import { getLocaleFromForm } from "../../server/locale-from-form";
import { getRequestTenantContext } from "../../server/request-tenant-context";
import { createCoverageRepository } from "../insurance-coverage/coverage-repository";
import { createOwnCoverageRepository } from "./own-coverage-repository";
import {
  endOwnCoverageInputSchema,
  ownCoverageIdSchema,
  ownCoverageInputSchema,
} from "./own-coverage-schemas";
import { addOwnCoverage, endOwnCoverage, removeOwnCoverage, updateOwnCoverage } from "./own-coverage-service";

function field(formData: FormData, name: string): string | undefined {
  const value = formData.get(name);
  return typeof value === "string" && value.trim() !== "" ? value.trim() : undefined;
}

/** Adds one of the household's own coverages, or corrects it when the form names one. */
export async function saveOwnCoverageAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const context = await getRequestTenantContext();
  if (!context.ok) return { ok: false, code: context.error.code };
  const { locale, formatLocale } = getLocaleFromForm(formData);
  const instrumentTypes = formData.getAll("instrumentType");
  const institutionIds = formData.getAll("institutionId");
  const accountIds = formData.getAll("accountId");
  if (instrumentTypes.length === 0) return { ok: false, code: "no_products_chosen" };
  if (institutionIds.length + accountIds.length === 0) return { ok: false, code: "no_place_chosen" };
  const isUnlimited = formData.get("isUnlimited") === "on";
  const limit = isUnlimited ? null : parseLocalizedDecimal(field(formData, "limit") ?? "", formatLocale);
  const coveredPercent = parseLocalizedDecimal(field(formData, "coveredPercent") ?? "", formatLocale);
  if (limit === undefined || coveredPercent === undefined) return { ok: false, code: "invalid_amount" };
  const guarantor = field(formData, "guarantor");
  const input = ownCoverageInputSchema.safeParse({
    name: field(formData, "name"),
    guarantorName: guarantor === "other" ? field(formData, "guarantorName") : undefined,
    guarantorInstitutionId: guarantor === "other" ? undefined : guarantor,
    currency: field(formData, "currency"),
    limit,
    coveredPercent,
    scope: field(formData, "scope"),
    coversInterest: formData.get("coversInterest") === "on",
    instrumentTypes,
    effectiveFrom: field(formData, "effectiveFrom"),
    effectiveTo: field(formData, "effectiveTo"),
    institutionIds,
    accountIds,
    note: field(formData, "note"),
  });
  if (!input.success) return { ok: false, code: "invalid_request" };
  const db = getDatabase();
  const dependencies = {
    ownCoverages: createOwnCoverageRepository(db),
    coverage: createCoverageRepository(db),
  };
  const id = field(formData, "ownCoverageId");
  if (id === undefined) {
    const added = await addOwnCoverage(context.value, input.data, dependencies);
    if (!added.ok) return { ok: false, code: added.error.code };
  } else {
    const target = ownCoverageIdSchema.safeParse({ ownCoverageId: id });
    if (!target.success) return { ok: false, code: "invalid_request" };
    const { ownCoverageId } = target.data;
    const updated = await updateOwnCoverage(context.value, ownCoverageId, input.data, dependencies);
    if (!updated.ok) return { ok: false, code: updated.error.code };
  }
  revalidatePath("/", "layout");
  redirect({ href: "/coverage/own", locale });
  return { ok: true };
}

/** Sets the last day one applies. */
export async function endOwnCoverageAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const context = await getRequestTenantContext();
  if (!context.ok) return { ok: false, code: context.error.code };
  const input = endOwnCoverageInputSchema.safeParse({
    ownCoverageId: field(formData, "ownCoverageId"),
    effectiveTo: field(formData, "effectiveTo"),
  });
  if (!input.success) return { ok: false, code: "invalid_request" };
  const ended = await endOwnCoverage(context.value, input.data, createOwnCoverageRepository(getDatabase()));
  if (!ended.ok) return { ok: false, code: ended.error.code };
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Removes one. */
export async function removeOwnCoverageAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const context = await getRequestTenantContext();
  if (!context.ok) return { ok: false, code: context.error.code };
  const input = ownCoverageIdSchema.safeParse({ ownCoverageId: field(formData, "ownCoverageId") });
  if (!input.success) return { ok: false, code: "invalid_request" };
  const ownCoverages = createOwnCoverageRepository(getDatabase());
  const removed = await removeOwnCoverage(context.value, input.data.ownCoverageId, ownCoverages);
  if (!removed.ok) return { ok: false, code: removed.error.code };
  revalidatePath("/", "layout");
  return { ok: true };
}
