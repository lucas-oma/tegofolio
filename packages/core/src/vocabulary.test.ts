// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from "vitest";

import { UNCOVERED_REASONS, UNDETERMINED_REASONS } from "./coverage-types";
import { isInstitutionType, INSTITUTION_TYPES } from "./institution-type";
import { INSTRUMENT_TYPES, isInstrumentType } from "./instrument-type";
import {
  AGGREGATION_METHODS,
  COINSURANCE_BASES,
  COVERAGE_SCOPES,
  COVERED_BASES,
  DEPOSIT_PURPOSES,
  DEPOSITOR_EXCLUSIONS,
  FX_CONVERSION_DATES,
  JOINT_ACCOUNT_METHODS,
  PAYOUT_CURRENCY_RULES,
  PAYOUT_ORDERINGS,
  RESOLUTION_MECHANISMS,
  SCHEME_OVERRIDE_TYPES,
} from "./insurance-scheme";
import {
  ACCOUNT_KINDS,
  ACTIVITY_TYPES,
  CASHFLOW_KINDS,
  CASHFLOW_STATUSES,
  INSTITUTION_STATUSES,
  PAYOUT_DEBT_TREATMENTS,
  SENIORITIES,
  SHARE_TYPES,
  SNAPSHOT_SOURCES,
  TRACKING_MODES,
  VALUATION_MODES,
} from "./ledger-vocabulary";

const SNAKE_CASE = /^[a-z][a-z0-9]*(_[a-z0-9]+)*$/;

describe("core vocabularies", () => {
  it("are snake_case English values without duplicates", () => {
    for (const values of [
      INSTRUMENT_TYPES,
      INSTITUTION_TYPES,
      AGGREGATION_METHODS,
      COINSURANCE_BASES,
      COVERAGE_SCOPES,
      COVERED_BASES,
      DEPOSIT_PURPOSES,
      DEPOSITOR_EXCLUSIONS,
      FX_CONVERSION_DATES,
      JOINT_ACCOUNT_METHODS,
      PAYOUT_CURRENCY_RULES,
      PAYOUT_ORDERINGS,
      RESOLUTION_MECHANISMS,
      SCHEME_OVERRIDE_TYPES,
      ACCOUNT_KINDS,
      ACTIVITY_TYPES,
      CASHFLOW_KINDS,
      CASHFLOW_STATUSES,
      INSTITUTION_STATUSES,
      PAYOUT_DEBT_TREATMENTS,
      SENIORITIES,
      SHARE_TYPES,
      SNAPSHOT_SOURCES,
      TRACKING_MODES,
      VALUATION_MODES,
      UNCOVERED_REASONS,
      UNDETERMINED_REASONS,
    ]) {
      expect(new Set(values).size).toBe(values.length);
      for (const value of values) expect(value).toMatch(SNAKE_CASE);
    }
  });

  it("recognize their own members only", () => {
    expect(isInstrumentType("time_deposit")).toBe(true);
    expect(isInstrumentType("cda")).toBe(false);
    expect(isInstitutionType("finance_company")).toBe(true);
    expect(isInstitutionType("financiera")).toBe(false);
  });
});
