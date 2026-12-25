// SPDX-License-Identifier: AGPL-3.0-only
import { err, ok, parseIsoDate, type IsoDate, type Result } from "@tego/core";

import { type AppError } from "../../server/domain-error-mapping";
import { type TenantContext } from "../../server/tenant-context";
import { type InstitutionRepository } from "../institutions/institution-repository";
import { type ResolutionRepository } from "./resolution-repository";
import { type MarkInstitutionStatusInput } from "./resolution-schemas";

/**
 * Marks an institution's status for the household only, e.g. a failure the instance's operator hasn't
 * recorded (ADR-0028 §2). It never changes the official status or another household's view.
 */
export async function markInstitutionStatus(
  context: TenantContext,
  input: MarkInstitutionStatusInput,
  dependencies: {
    readonly institutions: InstitutionRepository;
    readonly resolutions: ResolutionRepository;
    readonly asOf: IsoDate;
  },
): Promise<Result<{ readonly eventId: string }, AppError>> {
  const { tenantId, userId } = context;
  const { institutions, resolutions, asOf } = dependencies;
  const { institutionId, status, note, acquirerInstitutionId, exchangeRates } = input;
  const effectiveDate = parseIsoDate(input.effectiveDate);
  if (!effectiveDate.ok || acquirerInstitutionId === institutionId) return err({ code: "invalid_request" });
  if (effectiveDate.value > asOf) return err({ code: "status_in_future" });
  if ((await institutions.findVisible(tenantId, institutionId)) === undefined) {
    return err({ code: "institution_not_found" });
  }
  if (
    acquirerInstitutionId !== undefined &&
    (await institutions.findVisible(tenantId, acquirerInstitutionId)) === undefined
  ) {
    return err({ code: "institution_not_found" });
  }
  const eventId = await resolutions.recordOwnStatus(tenantId, {
    institutionId,
    status,
    effectiveDate: effectiveDate.value,
    note,
    recordedBy: userId,
    details: { acquirerInstitutionId, exchangeRates },
  });
  return eventId === undefined ? err({ code: "status_already_marked" }) : ok({ eventId });
}

/** Undoes one of the household's own markings; everything goes back to how it was. */
export async function retractInstitutionStatus(
  context: TenantContext,
  eventId: string,
  resolutions: ResolutionRepository,
): Promise<Result<void, AppError>> {
  const retracted = await resolutions.retractOwnStatus(context.tenantId, eventId, context.userId);
  return retracted ? ok(undefined) : err({ code: "not_found" });
}
