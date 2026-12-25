// SPDX-License-Identifier: AGPL-3.0-only
import { type CoverageAmounts } from "./coverage-types";
import { type CurrencyCode } from "./currency";
import {
  type PayoutCurrencyRule,
  type PayoutOrdering,
  type ResolutionMechanism,
  type SchemeVersion,
} from "./insurance-scheme";
import { addDays, type IsoDate } from "./iso-date";
import { isZeroMoney, sumMoney, type Money } from "./money";

/** The rules of a scheme version that say how and when it pays. */
export type FailureRules = Pick<
  SchemeVersion,
  | "payoutCurrency"
  | "payoutDeadlineDays"
  | "payoutDeadlineExtensionDays"
  | "payoutOrdering"
  | "resolutionMechanisms"
>;

/** How and by when the insured amount would arrive. Dates the scheme doesn't set are `undefined`. */
export type InsuranceTiming = {
  readonly deadline: IsoDate | undefined;
  /** The latest date if the authority uses its extension. */
  readonly extendedDeadline: IsoDate | undefined;
  readonly currency: PayoutCurrencyRule;
  readonly ordering: PayoutOrdering | undefined;
  readonly mechanisms: readonly ResolutionMechanism[];
};

/** What would happen to a household's money at a failed institution. */
export type FailureOutcome = {
  /** Paid by the insurance, or moved to another institution. */
  readonly insured: Money;
  /** Pays off the household's debts there. */
  readonly netted: Money;
  /** Left to claim in the liquidation, with no date and no guarantee. */
  readonly claim: Money;
  /** `undefined` when the insurance would pay nothing. */
  readonly insurance: InsuranceTiming | undefined;
};

/**
 * What a household would get back if an institution failed on `resolutionDate`, from its coverage there on
 * that date (ADR-0027 §5). Deadlines are calendar days from the resolution date. `rules` is `undefined` when
 * no scheme covers the institution.
 */
export function simulateFailure(options: {
  readonly units: readonly CoverageAmounts[];
  readonly currency: CurrencyCode;
  readonly rules: FailureRules | undefined;
  readonly resolutionDate: IsoDate;
}): FailureOutcome {
  const { units, currency, rules, resolutionDate } = options;
  const sum = (bucket: keyof CoverageAmounts): Money =>
    sumMoney(
      units.map((unit) => unit[bucket]),
      currency,
    );
  const insured = sum("covered");
  return {
    insured,
    netted: sum("netted"),
    claim: sum("uncovered"),
    insurance: rules === undefined || isZeroMoney(insured) ? undefined : getTiming(rules, resolutionDate),
  };
}

function getTiming(rules: FailureRules, resolutionDate: IsoDate): InsuranceTiming {
  const { payoutDeadlineDays: days, payoutDeadlineExtensionDays: extensionDays } = rules;
  return {
    deadline: days === undefined ? undefined : addDays(resolutionDate, days),
    extendedDeadline:
      days === undefined || extensionDays === undefined
        ? undefined
        : addDays(resolutionDate, days + extensionDays),
    currency: rules.payoutCurrency,
    ordering: rules.payoutOrdering,
    mechanisms: rules.resolutionMechanisms,
  };
}
