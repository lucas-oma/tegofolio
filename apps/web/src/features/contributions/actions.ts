// SPDX-License-Identifier: AGPL-3.0-only
"use server";

import { type Result } from "@tego/core";
import { listContributionLimits } from "@tego/jurisdictions-loader/catalog";
import { revalidatePath } from "next/cache";

import { getServerEnv } from "../../env";
import { parseLocalizedDecimal } from "../../i18n/parse-localized-decimal";
import { type ActionResult } from "../../server/action-result";
import { getBusinessDate } from "../../server/business-date";
import { getDatabase } from "../../server/database";
import { type AppError } from "../../server/domain-error-mapping";
import { getLocaleFromForm } from "../../server/locale-from-form";
import { getRequestTenantContext } from "../../server/request-tenant-context";
import { createContributionRepository } from "./contribution-repository";
import {
  contributionIdSchema,
  contributionInputSchema,
  createBirthYearInputSchema,
  planTypeInputSchema,
} from "./contribution-schemas";
import { addContribution, deleteContribution, setBirthYear, setPlanType } from "./contribution-service";

function field(formData: FormData, name: string): string | undefined {
  const value = formData.get(name);
  return typeof value === "string" && value.trim() !== "" ? value.trim() : undefined;
}

function getDependencies() {
  const env = getServerEnv();
  return {
    contributions: createContributionRepository(getDatabase()),
    limits: listContributionLimits(env.ENABLED_JURISDICTIONS),
    asOf: getBusinessDate({ now: new Date(), timeZone: env.BUSINESS_TIME_ZONE }),
  };
}

function finish(result: Result<void, AppError>): ActionResult {
  if (!result.ok) return { ok: false, code: result.error.code };
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Marks an account as a kind of plan with a yearly limit, or as none. */
export async function setPlanTypeAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const context = await getRequestTenantContext();
  if (!context.ok) return { ok: false, code: context.error.code };
  const input = planTypeInputSchema.safeParse({
    accountId: field(formData, "accountId"),
    planType: field(formData, "planType"),
  });
  if (!input.success) return { ok: false, code: "invalid_request" };
  return finish(await setPlanType(context.value, input.data, getDependencies()));
}

/** Writes down what someone put in. */
export async function addContributionAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const context = await getRequestTenantContext();
  if (!context.ok) return { ok: false, code: context.error.code };
  const amount = parseLocalizedDecimal(
    field(formData, "amount") ?? "",
    getLocaleFromForm(formData).formatLocale,
  );
  if (amount === undefined) return { ok: false, code: "invalid_amount" };
  const input = contributionInputSchema.safeParse({
    accountId: field(formData, "accountId"),
    householdMemberId: field(formData, "householdMemberId"),
    contributedOn: field(formData, "contributedOn"),
    limitYear: field(formData, "limitYear"),
    amount,
    note: field(formData, "note"),
  });
  if (!input.success) return { ok: false, code: "invalid_request" };
  return finish(await addContribution(context.value, input.data, getDependencies()));
}

export async function deleteContributionAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const context = await getRequestTenantContext();
  if (!context.ok) return { ok: false, code: context.error.code };
  const input = contributionIdSchema.safeParse({ contributionId: field(formData, "contributionId") });
  if (!input.success) return { ok: false, code: "invalid_request" };
  return finish(await deleteContribution(context.value, input.data.contributionId, getDependencies()));
}

/** Saves the year someone was born; empty forgets it. */
export async function setBirthYearAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const context = await getRequestTenantContext();
  if (!context.ok) return { ok: false, code: context.error.code };
  const dependencies = getDependencies();
  const input = createBirthYearInputSchema(Number(dependencies.asOf.slice(0, 4))).safeParse({
    householdMemberId: field(formData, "householdMemberId"),
    birthYear: field(formData, "birthYear"),
  });
  if (!input.success) return { ok: false, code: "invalid_request" };
  return finish(await setBirthYear(context.value, input.data, dependencies));
}
