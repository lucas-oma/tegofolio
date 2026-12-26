// SPDX-License-Identifier: AGPL-3.0-only
import { err, isInstrumentType, isIssuerObligation, ok, type Result } from "@tego/core";

import { type AppError } from "../../server/domain-error-mapping";
import { type TenantContext } from "../../server/tenant-context";
import { type InstitutionRepository } from "../institutions/institution-repository";

/** Whether a product can be owed by someone other than the institution that keeps it (deposits and bonds). */
export function canHaveIssuer(instrumentType: string): boolean {
  return isInstrumentType(instrumentType) && isIssuerObligation(instrumentType) && instrumentType !== "cash";
}

/**
 * The issuer to store for a product: `null` when the account's own institution owes it. The issuer must be
 * visible to the household, and the product a deposit or a bond.
 */
export async function resolveIssuer(
  context: TenantContext,
  input: {
    readonly issuerInstitutionId: string | undefined;
    readonly instrumentType: string;
    readonly accountInstitutionId: string | undefined;
  },
  institutions: InstitutionRepository,
): Promise<Result<string | null, AppError>> {
  const { issuerInstitutionId, instrumentType, accountInstitutionId } = input;
  if (issuerInstitutionId === undefined) return ok(null);
  if (!canHaveIssuer(instrumentType)) return err({ code: "invalid_request" });
  const issuer = await institutions.findVisible(context.tenantId, issuerInstitutionId);
  if (issuer === undefined) return err({ code: "institution_not_found" });
  return ok(issuer.id === accountInstitutionId ? null : issuer.id);
}
