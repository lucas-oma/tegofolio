// SPDX-License-Identifier: AGPL-3.0-only
import { type InstitutionType } from "@tego/core";
import { type InsuranceRulesData } from "@tego/jurisdictions-schema";

/** What the page sends to every visitor: public reference data, the same for everyone (ADR-0034). */
export type CalculatorData = {
  readonly rules: InsuranceRulesData;
  readonly institutions: readonly CalculatorInstitution[];
  /** The latest official rate of each pair. */
  readonly rates: readonly CalculatorRate[];
};

export type CalculatorInstitution = {
  readonly institutionId: string;
  readonly name: string;
  readonly type: InstitutionType;
  readonly packKey: string;
  readonly groupKey: string | null;
  readonly jurisdiction: string;
  /** Officially in resolution or liquidation. */
  readonly hasFailed: boolean;
};

export type CalculatorRate = {
  readonly base: string;
  readonly quote: string;
  readonly rate: string;
  readonly rateDate: string;
  readonly source: string;
};
