// SPDX-License-Identifier: AGPL-3.0-only
import {
  buildOwnScheme,
  createMoney,
  err,
  fromPercent,
  isZeroMoney,
  ok,
  parseIsoDate,
  roundMoney,
  type Result,
} from "@tego/core";

import { type AppError } from "../../server/domain-error-mapping";
import { type TenantContext } from "../../server/tenant-context";
import { type CoverageRepository } from "../insurance-coverage/coverage-repository";
import { type OwnCoverageRepository, type StoredOwnCoverage } from "./own-coverage-repository";
import { type OwnCoverageInput } from "./own-coverage-schemas";

type OwnCoverageDependencies = {
  readonly ownCoverages: OwnCoverageRepository;
  readonly coverage: CoverageRepository;
};

/** Stated with every rule, because Tego can't check what a household types. */
const UNCHECKED = "Stated by the household";

/** Adds coverage the household defines. It applies after those it already has. */
export async function addOwnCoverage(
  context: TenantContext,
  input: OwnCoverageInput,
  dependencies: OwnCoverageDependencies,
): Promise<Result<{ readonly ownCoverageId: string }, AppError>> {
  const values = await toStoredValues(context, input, dependencies.coverage);
  if (!values.ok) return values;
  const { tenantId, userId } = context;
  const ownCoverageId = await dependencies.ownCoverages.addOwnCoverage(tenantId, values.value, userId);
  return ok({ ownCoverageId });
}

/** Fixes a mistake in one. When its terms change on a date, end it and add another instead. */
export async function updateOwnCoverage(
  context: TenantContext,
  ownCoverageId: string,
  input: OwnCoverageInput,
  dependencies: OwnCoverageDependencies,
): Promise<Result<void, AppError>> {
  const values = await toStoredValues(context, input, dependencies.coverage);
  if (!values.ok) return values;
  const { ownCoverages } = dependencies;
  const updated = await ownCoverages.updateOwnCoverage(context.tenantId, ownCoverageId, values.value);
  return updated ? ok(undefined) : err({ code: "not_found" });
}

/** Sets the last day one applies. */
export async function endOwnCoverage(
  context: TenantContext,
  input: { readonly ownCoverageId: string; readonly effectiveTo: string },
  ownCoverages: OwnCoverageRepository,
): Promise<Result<void, AppError>> {
  const effectiveTo = parseIsoDate(input.effectiveTo);
  if (!effectiveTo.ok) return err({ code: "invalid_request" });
  const stored = (await ownCoverages.listOwnCoverages(context.tenantId)).find(
    ({ id }) => id === input.ownCoverageId,
  );
  if (stored === undefined) return err({ code: "not_found" });
  if (effectiveTo.value < stored.effectiveFrom) return err({ code: "ends_before_start" });
  await ownCoverages.endOwnCoverage(context.tenantId, stored.id, effectiveTo.value);
  return ok(undefined);
}

/** Removes one, as if it had never been there. */
export async function removeOwnCoverage(
  context: TenantContext,
  ownCoverageId: string,
  ownCoverages: OwnCoverageRepository,
): Promise<Result<void, AppError>> {
  const removed = await ownCoverages.removeOwnCoverage(context.tenantId, ownCoverageId);
  return removed ? ok(undefined) : err({ code: "not_found" });
}

async function toStoredValues(
  { tenantId }: TenantContext,
  input: OwnCoverageInput,
  coverage: CoverageRepository,
): Promise<Result<Omit<StoredOwnCoverage, "id">, AppError>> {
  const effectiveFrom = parseIsoDate(input.effectiveFrom);
  const effectiveTo = input.effectiveTo === undefined ? undefined : parseIsoDate(input.effectiveTo);
  if (!effectiveFrom.ok || effectiveTo?.ok === false) return err({ code: "invalid_request" });
  if (effectiveTo !== undefined && effectiveTo.value < effectiveFrom.value) {
    return err({ code: "ends_before_start" });
  }
  const { currency, name, guarantorName, guarantorInstitutionId, note } = input;
  const cap = input.limit === null ? undefined : roundMoney(createMoney(input.limit, currency));
  if (cap !== undefined && isZeroMoney(cap)) return err({ code: "invalid_request" });

  // Only what the household can see: its accounts at an institution, official institutions and its own.
  const [institutions, accounts] = await Promise.all([
    coverage.listInstitutions(tenantId),
    coverage.listAccounts(tenantId),
  ]);
  const knownInstitutions = new Set(institutions.map(({ institutionId }) => institutionId));
  const knownAccounts = new Set(
    accounts.flatMap(({ accountId, institutionId }) => (institutionId === null ? [] : [accountId])),
  );
  const institutionIds = [...new Set(input.institutionIds)];
  const accountIds = [...new Set(input.accountIds)];
  if (
    ![...institutionIds, ...(guarantorInstitutionId === undefined ? [] : [guarantorInstitutionId])].every(
      (id) => knownInstitutions.has(id),
    )
  ) {
    return err({ code: "institution_not_found" });
  }
  if (!accountIds.every((id) => knownAccounts.has(id))) return err({ code: "account_not_found" });

  const { versions } = buildOwnScheme("own", {
    name,
    guarantorName,
    currency,
    cap,
    coveredRatio: fromPercent(input.coveredPercent),
    scope: input.scope,
    coversInterest: input.coversInterest,
    instrumentTypes: [...new Set(input.instrumentTypes)],
    effectiveFrom: effectiveFrom.value,
    effectiveTo: effectiveTo?.value,
    source: { note, todoVerify: UNCHECKED },
  });
  const [version] = versions;
  if (version === undefined) return err({ code: "unexpected" });
  return ok({
    name,
    guarantorName,
    guarantorInstitutionId,
    currency,
    effectiveFrom: effectiveFrom.value,
    effectiveTo: effectiveTo?.value,
    version,
    note,
    institutionIds,
    accountIds,
  });
}
