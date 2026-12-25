// SPDX-License-Identifier: AGPL-3.0-only
import { err, ok, type Result } from "@tego/core";

import { type AppError } from "../../server/domain-error-mapping";
import { type TenantContext } from "../../server/tenant-context";
import { type InstitutionRepository } from "../institutions/institution-repository";
import { type CoverageDetailRepository } from "./coverage-detail-repository";
import {
  isDepositType,
  type SetDepositorExclusionsInput,
  type SetDepositPurposeInput,
  type SetSecondaryMarketAcquisitionInput,
} from "./coverage-detail-schemas";

/** Records what a deposit is for, since some schemes cover certain purposes in full. */
export async function setDepositPurpose(
  context: TenantContext,
  input: SetDepositPurposeInput,
  coverageDetails: CoverageDetailRepository,
): Promise<Result<void, AppError>> {
  const instrumentType = await coverageDetails.findPositionType(context.tenantId, input.positionId);
  if (instrumentType === undefined) return err({ code: "position_not_found" });
  if (!isDepositType(instrumentType)) return err({ code: "invalid_request" });
  await coverageDetails.updateDepositPurpose(context.tenantId, input.positionId, input.depositPurpose);
  return ok(undefined);
}

/** Records whether a time deposit was bought from another holder, which can delay an insurance payout. */
export async function setSecondaryMarketAcquisition(
  context: TenantContext,
  input: SetSecondaryMarketAcquisitionInput,
  coverageDetails: CoverageDetailRepository,
): Promise<Result<void, AppError>> {
  const { positionId, isSecondaryMarketAcquisition } = input;
  const instrumentType = await coverageDetails.findPositionType(context.tenantId, positionId);
  if (instrumentType === undefined) return err({ code: "position_not_found" });
  if (instrumentType !== "time_deposit") return err({ code: "invalid_request" });
  await coverageDetails.updateSecondaryMarketAcquisition(
    context.tenantId,
    positionId,
    isSecondaryMarketAcquisition,
  );
  return ok(undefined);
}

/** Records a member's links with an institution, since schemes may not cover its directors or relatives. */
export async function setDepositorExclusions(
  context: TenantContext,
  input: SetDepositorExclusionsInput,
  repositories: {
    readonly coverageDetails: CoverageDetailRepository;
    readonly institutions: InstitutionRepository;
  },
): Promise<Result<void, AppError>> {
  const { householdMemberId, institutionId } = input;
  const institution = await repositories.institutions.findVisible(context.tenantId, institutionId);
  if (institution === undefined) return err({ code: "institution_not_found" });
  const isReplaced = await repositories.coverageDetails.replaceExclusions(
    context.tenantId,
    { householdMemberId, institutionId },
    input.exclusions,
  );
  return isReplaced ? ok(undefined) : err({ code: "not_found" });
}
