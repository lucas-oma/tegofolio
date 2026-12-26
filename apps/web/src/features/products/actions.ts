// SPDX-License-Identifier: AGPL-3.0-only
"use server";

import { revalidatePath } from "next/cache";

import { getServerEnv } from "../../env";
import { type ActionResult } from "../../server/action-result";
import { getBusinessDate } from "../../server/business-date";
import { getDatabase } from "../../server/database";
import { getRequestTenantContext } from "../../server/request-tenant-context";
import { readInstitutionFromForm } from "../institutions/institution-from-form";
import { createInstitutionRepository } from "../institutions/institution-repository";
import { createResolutionRepository } from "../resolutions/resolution-repository";
import { createProductRepository } from "./product-repository";
import { setProductIssuerInputSchema } from "./product-schemas";
import { setProductIssuer } from "./product-service";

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
