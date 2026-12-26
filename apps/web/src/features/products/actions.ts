// SPDX-License-Identifier: AGPL-3.0-only
"use server";

import { revalidatePath } from "next/cache";

import { getServerEnv } from "../../env";
import { redirect } from "../../i18n/navigation";
import { type ActionResult } from "../../server/action-result";
import { getBusinessDate } from "../../server/business-date";
import { getDatabase } from "../../server/database";
import { getLocaleFromForm } from "../../server/locale-from-form";
import { getRequestTenantContext } from "../../server/request-tenant-context";
import { readInstitutionFromForm } from "../institutions/institution-from-form";
import { createInstitutionRepository } from "../institutions/institution-repository";
import { createResolutionRepository } from "../resolutions/resolution-repository";
import { createProductRepository } from "./product-repository";
import {
  deleteProductInputSchema,
  renameProductInputSchema,
  setProductCountryInputSchema,
  setProductIssuerInputSchema,
} from "./product-schemas";
import { deleteProduct, renameProduct, setProductCountry, setProductIssuer } from "./product-service";

const today = () => getBusinessDate({ now: new Date(), timeZone: getServerEnv().BUSINESS_TIME_ZONE });

/** Saves who issued a product; an empty choice means the account's institution. */
export async function setProductIssuerAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const context = await getRequestTenantContext();
  if (!context.ok) return { ok: false, code: context.error.code };
  const db = getDatabase();
  const institutions = createInstitutionRepository(db);
  const issuer = await readInstitutionFromForm(context.value, formData, "issuerInstitutionId", institutions);
  if (!issuer.ok) return { ok: false, code: issuer.error.code };
  const input = setProductIssuerInputSchema.safeParse({
    positionId: formData.get("positionId"),
    issuerInstitutionId: issuer.value ?? null,
  });
  if (!input.success) return { ok: false, code: "invalid_request" };
  const saved = await setProductIssuer(context.value, input.data, {
    products: createProductRepository(db),
    institutions,
    resolutions: createResolutionRepository(db),
    asOf: today(),
  });
  if (!saved.ok) return { ok: false, code: saved.error.code };
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Saves a product's new name. */
export async function renameProductAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const context = await getRequestTenantContext();
  if (!context.ok) return { ok: false, code: context.error.code };
  const input = renameProductInputSchema.safeParse({
    positionId: formData.get("id"),
    name: formData.get("name"),
  });
  if (!input.success) return { ok: false, code: "invalid_request" };
  const renamed = await renameProduct(context.value, input.data, createProductRepository(getDatabase()));
  if (!renamed.ok) return { ok: false, code: renamed.error.code };
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Saves the country a product is counted under; an empty choice means none. */
export async function setProductCountryAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const context = await getRequestTenantContext();
  if (!context.ok) return { ok: false, code: context.error.code };
  const countryCode = formData.get("countryCode");
  const input = setProductCountryInputSchema.safeParse({
    positionId: formData.get("positionId"),
    countryCode: countryCode === "" ? null : countryCode,
  });
  if (!input.success) return { ok: false, code: "invalid_request" };
  const saved = await setProductCountry(context.value, input.data, createProductRepository(getDatabase()));
  if (!saved.ok) return { ok: false, code: saved.error.code };
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Deletes a product, then goes back to its account. */
export async function deleteProductAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const context = await getRequestTenantContext();
  if (!context.ok) return { ok: false, code: context.error.code };
  const { locale } = getLocaleFromForm(formData);
  const input = deleteProductInputSchema.safeParse({ positionId: formData.get("id") });
  if (!input.success) return { ok: false, code: "invalid_request" };
  const db = getDatabase();
  const products = createProductRepository(db);
  const accountId = await products.findAccountId(context.value.tenantId, input.data.positionId);
  const deleted = await deleteProduct(context.value, input.data, {
    products,
    resolutions: createResolutionRepository(db),
    asOf: today(),
  });
  if (!deleted.ok) return { ok: false, code: deleted.error.code };
  revalidatePath("/", "layout");
  redirect({ href: accountId === undefined ? "/" : `/accounts/${accountId}`, locale });
  return { ok: true };
}
