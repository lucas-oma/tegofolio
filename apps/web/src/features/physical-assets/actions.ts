// SPDX-License-Identifier: AGPL-3.0-only
"use server";

import { revalidatePath } from "next/cache";

import { getServerEnv } from "../../env";
import { redirect } from "../../i18n/navigation";
import { parseLocalizedDecimal } from "../../i18n/parse-localized-decimal";
import { type ActionResult } from "../../server/action-result";
import { getBusinessDate } from "../../server/business-date";
import { getDatabase } from "../../server/database";
import { getLocaleFromForm } from "../../server/locale-from-form";
import { getRequestTenantContext } from "../../server/request-tenant-context";
import { createAccountRepository } from "../accounts/account-repository";
import { createBalanceRepository } from "../balances/balance-repository";
import { createResolutionRepository } from "../resolutions/resolution-repository";
import { createPhysicalAssetRepository } from "./physical-asset-repository";
import {
  addPhysicalAssetInputSchema,
  deletePhysicalAssetInputSchema,
  recordAssetValueInputSchema,
  renamePhysicalAssetInputSchema,
  sellPhysicalAssetInputSchema,
  undoAssetSaleInputSchema,
} from "./physical-asset-schemas";
import {
  addPhysicalAsset,
  deletePhysicalAsset,
  recordAssetValue,
  renamePhysicalAsset,
  sellPhysicalAsset,
  undoAssetSale,
} from "./physical-asset-service";

/** The value as typed in the user's locale, as a decimal string; `undefined` if it isn't a number. */
function readValue(formData: FormData): string | undefined {
  const raw = formData.get("value");
  if (typeof raw !== "string") return undefined;
  return parseLocalizedDecimal(raw.trim(), getLocaleFromForm(formData).formatLocale);
}

/** Adds a house, a car, a watch… with its value on a date. */
export async function addPhysicalAssetAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult & { assetId?: string }> {
  const context = await getRequestTenantContext();
  if (!context.ok) return { ok: false, code: context.error.code };
  const value = readValue(formData);
  if (value === undefined) return { ok: false, code: "invalid_amount" };
  const input = addPhysicalAssetInputSchema.safeParse({
    instrumentType: formData.get("instrumentType"),
    name: formData.get("name"),
    currency: formData.get("currency"),
    asOfDate: formData.get("asOfDate"),
    value,
  });
  if (!input.success) return { ok: false, code: "invalid_request" };
  const db = getDatabase();
  const added = await addPhysicalAsset(context.value, input.data, {
    accounts: createAccountRepository(db),
    assets: createPhysicalAssetRepository(db),
  });
  if (!added.ok) return { ok: false, code: added.error.code };
  revalidatePath("/", "layout");
  return { ok: true, assetId: added.value.assetId };
}

/** Records what an asset is worth on a date. */
export async function recordAssetValueAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const context = await getRequestTenantContext();
  if (!context.ok) return { ok: false, code: context.error.code };
  const value = readValue(formData);
  if (value === undefined) return { ok: false, code: "invalid_amount" };
  const input = recordAssetValueInputSchema.safeParse({
    assetId: formData.get("assetId"),
    asOfDate: formData.get("asOfDate"),
    value,
  });
  if (!input.success) return { ok: false, code: "invalid_request" };
  const db = getDatabase();
  const recorded = await recordAssetValue(context.value, input.data, {
    assets: createPhysicalAssetRepository(db),
    balances: createBalanceRepository(db),
  });
  if (!recorded.ok) return { ok: false, code: recorded.error.code };
  revalidatePath("/", "layout");
  return { ok: true };
}

const getToday = () => getBusinessDate({ now: new Date(), timeZone: getServerEnv().BUSINESS_TIME_ZONE });

/** Records that an asset was sold. */
export async function sellPhysicalAssetAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const context = await getRequestTenantContext();
  if (!context.ok) return { ok: false, code: context.error.code };
  const amount = readValue(formData);
  if (amount === undefined) return { ok: false, code: "invalid_amount" };
  const moneyPositionId = formData.get("moneyPositionId");
  const input = sellPhysicalAssetInputSchema.safeParse({
    assetId: formData.get("assetId"),
    soldOn: formData.get("soldOn"),
    amount,
    moneyPositionId: moneyPositionId === "" || moneyPositionId === null ? undefined : moneyPositionId,
  });
  if (!input.success) return { ok: false, code: "invalid_request" };
  const db = getDatabase();
  const sold = await sellPhysicalAsset(context.value, input.data, {
    assets: createPhysicalAssetRepository(db),
    balances: createBalanceRepository(db),
    resolutions: createResolutionRepository(db),
    asOf: getToday(),
  });
  if (!sold.ok) return { ok: false, code: sold.error.code };
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Undoes an asset's sale. */
export async function undoAssetSaleAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const context = await getRequestTenantContext();
  if (!context.ok) return { ok: false, code: context.error.code };
  const input = undoAssetSaleInputSchema.safeParse({ assetId: formData.get("assetId") });
  if (!input.success) return { ok: false, code: "invalid_request" };
  const undone = await undoAssetSale(context.value, input.data, {
    assets: createPhysicalAssetRepository(getDatabase()),
    asOf: getToday(),
  });
  if (!undone.ok) return { ok: false, code: undone.error.code };
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Saves an asset's new name. */
export async function renamePhysicalAssetAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const context = await getRequestTenantContext();
  if (!context.ok) return { ok: false, code: context.error.code };
  const input = renamePhysicalAssetInputSchema.safeParse({
    assetId: formData.get("id"),
    name: formData.get("name"),
  });
  if (!input.success) return { ok: false, code: "invalid_request" };
  const assets = createPhysicalAssetRepository(getDatabase());
  const renamed = await renamePhysicalAsset(context.value, input.data, assets);
  if (!renamed.ok) return { ok: false, code: renamed.error.code };
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Deletes an asset, then goes home. */
export async function deletePhysicalAssetAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const context = await getRequestTenantContext();
  if (!context.ok) return { ok: false, code: context.error.code };
  const { locale } = getLocaleFromForm(formData);
  const input = deletePhysicalAssetInputSchema.safeParse({ assetId: formData.get("id") });
  if (!input.success) return { ok: false, code: "invalid_request" };
  const assets = createPhysicalAssetRepository(getDatabase());
  const deleted = await deletePhysicalAsset(context.value, input.data, assets);
  if (!deleted.ok) return { ok: false, code: deleted.error.code };
  revalidatePath("/", "layout");
  redirect({ href: "/", locale });
  return { ok: true };
}
