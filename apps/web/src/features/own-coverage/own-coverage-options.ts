// SPDX-License-Identifier: AGPL-3.0-only
import { type TenantId } from "@tego/core";

import { type CoverageRepository } from "../insurance-coverage/coverage-repository";
import { type StoredOwnCoverage } from "./own-coverage-repository";
import { type OwnCoverageOptions } from "./own-coverage-schemas";

/** Institutions where the household has an account, plus those `stored` already uses, and its accounts there. */
export async function listOwnCoverageOptions(
  tenantId: TenantId,
  coverage: CoverageRepository,
  stored: readonly StoredOwnCoverage[] = [],
): Promise<OwnCoverageOptions> {
  const [institutions, accounts] = await Promise.all([
    coverage.listInstitutions(tenantId),
    coverage.listAccounts(tenantId),
  ]);
  const used = new Set([
    ...accounts.map(({ institutionId }) => institutionId),
    ...stored.flatMap((entry) => [...entry.institutionIds, entry.guarantorInstitutionId ?? null]),
  ]);
  const nameById = new Map(institutions.map(({ institutionId, name }) => [institutionId, name]));
  return {
    institutions: institutions
      .filter(({ institutionId }) => used.has(institutionId))
      .map(({ institutionId, name }) => ({ institutionId, name }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    accounts: accounts
      .flatMap(({ accountId, name, institutionId }) => {
        const institutionName = nameById.get(institutionId ?? "");
        return institutionName === undefined ? [] : [{ accountId, name, institutionName }];
      })
      .sort((a, b) => a.name.localeCompare(b.name)),
  };
}
