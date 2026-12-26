// SPDX-License-Identifier: AGPL-3.0-only
import { err, ok, type IsoDate, type Result } from "@tego/core";

import { type AppError } from "../../server/domain-error-mapping";
import { type TenantContext } from "../../server/tenant-context";
import { type InstitutionRepository } from "../institutions/institution-repository";
import { type ResolutionRepository } from "../resolutions/resolution-repository";
import { resolveIssuer } from "./product-issuer";
import { type ProductHistory, type ProductRepository } from "./product-repository";
import {
  type DeleteProductInput,
  type RenameProductInput,
  type SetProductCountryInput,
  type SetProductIssuerInput,
} from "./product-schemas";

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

/** Changes a product's name. */
export async function renameProduct(
  context: TenantContext,
  input: RenameProductInput,
  products: ProductRepository,
): Promise<Result<void, AppError>> {
  const isRenamed = await products.rename(context.tenantId, input.positionId, input.name);
  return isRenamed ? ok(undefined) : err({ code: "position_not_found" });
}

/** Sets the country a product is counted under. */
export async function setProductCountry(
  context: TenantContext,
  input: SetProductCountryInput,
  products: ProductRepository,
): Promise<Result<void, AppError>> {
  const isSaved = await products.updateCountry(context.tenantId, input.positionId, input.countryCode);
  return isSaved ? ok(undefined) : err({ code: "position_not_found" });
}

/** What has to be undone before deleting a product, if anything. */
function findDeletionBlocker(history: ProductHistory): AppError | undefined {
  if (history.isPartOfSettlement) return { code: "product_at_failed_institution" };
  if (history.isMoved) return { code: "product_moved" };
  if (history.isRenewed || history.isRenewal) return { code: "product_renewed" };
  if (history.hasEntries) return { code: "product_has_payments" };
  return undefined;
}

/**
 * Deletes a product added by mistake, or no longer wanted: it stops counting on every date. Refused, saying
 * what to undo first, when it has a history other things depend on (ADR-0031 §3).
 */
export async function deleteProduct(
  context: TenantContext,
  input: DeleteProductInput,
  dependencies: {
    readonly products: ProductRepository;
    readonly resolutions: ResolutionRepository;
    readonly asOf: IsoDate;
  },
): Promise<Result<void, AppError>> {
  const { products, resolutions, asOf } = dependencies;
  const stopped = await resolutions.listStoppedPositions(context.tenantId, asOf);
  if (stopped.has(input.positionId)) return err({ code: "product_at_failed_institution" });
  const outcome = await products.deleteProduct(
    context.tenantId,
    input.positionId,
    context.userId,
    (history) => findDeletionBlocker(history) === undefined,
  );
  if (outcome === "deleted") return ok(undefined);
  return err(
    (outcome === undefined ? undefined : findDeletionBlocker(outcome)) ?? { code: "position_not_found" },
  );
}
