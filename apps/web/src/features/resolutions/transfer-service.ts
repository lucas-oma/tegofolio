// SPDX-License-Identifier: AGPL-3.0-only
import { err, ok, parseIsoDate, type IsoDate, type Result } from "@tego/core";

import { type AppError } from "../../server/domain-error-mapping";
import { type TenantContext } from "../../server/tenant-context";
import { type InstitutionRepository } from "../institutions/institution-repository";
import { type ResolutionRepository } from "./resolution-repository";
import { type TransferPositionsInput } from "./resolution-schemas";
import { type TransferRepository } from "./transfer-repository";

/**
 * Moves whole products from a failed institution to the one that took them over (ADR-0028 §6), with the same
 * terms. Only possible before the household confirms the split; later, what it's owed moves instead.
 */
export async function transferPositions(
  context: TenantContext,
  input: TransferPositionsInput,
  dependencies: {
    readonly transfers: TransferRepository;
    readonly institutions: InstitutionRepository;
    readonly resolutions: ResolutionRepository;
    readonly asOf: IsoDate;
  },
): Promise<Result<void, AppError>> {
  const { tenantId } = context;
  const { transfers, institutions, resolutions, asOf } = dependencies;
  const { institutionId, acquirerInstitutionId, positionIds } = input;
  const transferredOn = parseIsoDate(input.transferredOn);
  if (!transferredOn.ok || institutionId === acquirerInstitutionId) return err({ code: "invalid_request" });
  if (transferredOn.value > asOf) return err({ code: "receipt_in_future" });
  if (!(await institutions.listVisible(tenantId)).some(({ id }) => id === acquirerInstitutionId)) {
    return err({ code: "institution_not_found" });
  }
  const frozen = await resolutions.listFrozenPositions(tenantId, asOf);
  for (const positionId of positionIds) {
    const resolution = frozen.get(positionId);
    if (resolution?.institutionId !== institutionId) return err({ code: "settlement_outdated" });
    if (transferredOn.value < resolution.resolutionDate) return err({ code: "payment_before_failure" });
  }
  const moved = await transfers.transferPositions(tenantId, {
    institutionId,
    acquirerInstitutionId,
    positionIds,
    transferredOn: transferredOn.value,
  });
  return moved ? ok(undefined) : err({ code: "settlement_outdated" });
}

/** Puts a moved product back at the failed institution. */
export async function undoTransfer(
  context: TenantContext,
  positionId: string,
  transfers: TransferRepository,
): Promise<Result<void, AppError>> {
  const outcome = await transfers.undoTransfer(context.tenantId, positionId);
  return outcome === "undone" ? ok(undefined) : err({ code: outcome });
}
