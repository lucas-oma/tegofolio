// SPDX-License-Identifier: AGPL-3.0-only
import { err, ok, type IsoDate, type Result } from "@tego/core";

import { type AppError } from "../../server/domain-error-mapping";
import { type TenantContext } from "../../server/tenant-context";
import { type InstitutionRepository } from "../institutions/institution-repository";
import { type ResolutionRepository } from "../resolutions/resolution-repository";
import { resolveIssuer } from "./product-issuer";
import { type ProductRepository } from "./product-repository";
import { type SetProductIssuerInput } from "./product-schemas";

/**
 * Says who owes a deposit or bond kept somewhere else, so its coverage and concentration follow the issuer.
 * Not while its institution is failed: the failure's amounts depend on it.
 */
export async function setProductIssuer(
  context: TenantContext,
  input: SetProductIssuerInput,
  dependencies: {
    readonly products: ProductRepository;
    readonly institutions: InstitutionRepository;
    readonly resolutions: ResolutionRepository;
    readonly asOf: IsoDate;
  },
): Promise<Result<void, AppError>> {
  const { products, institutions, resolutions, asOf } = dependencies;
  const product = await products.findOpenProduct(context.tenantId, input.positionId);
  if (product === undefined) return err({ code: "position_not_found" });
  const issuer = await resolveIssuer(
    context,
    {
      issuerInstitutionId: input.issuerInstitutionId ?? undefined,
      instrumentType: product.instrumentType,
      accountInstitutionId: product.accountInstitutionId ?? undefined,
    },
    institutions,
  );
  if (!issuer.ok) return issuer;
  const stopped = await resolutions.listStoppedPositions(context.tenantId, asOf);
  if (stopped.has(product.positionId)) return err({ code: "product_at_failed_institution" });
  await products.updateIssuer(context.tenantId, product.positionId, issuer.value);
  return ok(undefined);
}
