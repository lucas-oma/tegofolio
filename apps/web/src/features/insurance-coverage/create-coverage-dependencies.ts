// SPDX-License-Identifier: AGPL-3.0-only
import { type IsoDate } from "@tego/core";
import { findBusinessDayCalendar, loadInsuranceRules, type Database } from "@tego/db";

import { createOwnerRepository } from "../accounts/owner-repository";
import { createBalanceRepository } from "../balances/balance-repository";
import { createReturnsRepository } from "../fixed-income/returns-repository";
import { createFxRateRepository } from "../fx/fx-rate-repository";
import { createOwnCoverageRepository } from "../own-coverage/own-coverage-repository";
import { createResolutionRepository } from "../resolutions/resolution-repository";
import { createCoverageDetailRepository } from "./coverage-detail-repository";
import { createCoverageRepository } from "./coverage-repository";
import { type CoverageDependencies } from "./coverage-service";

/** Everything the coverage service reads, from one database. */
export function createCoverageDependencies(db: Database, asOf: IsoDate): CoverageDependencies {
  return {
    balances: createBalanceRepository(db),
    owners: createOwnerRepository(db),
    coverage: createCoverageRepository(db),
    coverageDetails: createCoverageDetailRepository(db),
    fxRates: createFxRateRepository(db),
    loadRules: () => loadInsuranceRules(db),
    loadCalendar: (reference) => findBusinessDayCalendar(db, reference),
    returns: createReturnsRepository(db),
    resolutions: createResolutionRepository(db),
    ownCoverages: createOwnCoverageRepository(db),
    asOf,
  };
}
