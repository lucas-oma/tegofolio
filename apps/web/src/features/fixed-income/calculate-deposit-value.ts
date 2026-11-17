// SPDX-License-Identifier: AGPL-3.0-only
import {
  calculateAccruedInterest,
  NO_HOLIDAYS_CALENDAR,
  type CurrencyCode,
  type IsoDate,
  type Money,
} from "@tego/core";
import { parseFixedRateTerms } from "@tego/db";

import { type CalendarLoader } from "./cashflow-service";

/** What a deposit valued from its terms is worth on a date (ADR-0009 `accrual` valuation). */
export type DepositValue = { readonly principal: Money; readonly accruedInterest: Money };

/**
 * Principal plus interest accrued since the last coupon, as of `asOf`, from the stored terms. Interest
 * accrues on unadjusted dates, so the holiday calendar is only loaded for business-day counts (BUS/252).
 * `undefined` when the stored terms are invalid.
 */
export async function calculateDepositValue(options: {
  readonly terms: unknown;
  readonly currency: CurrencyCode;
  readonly asOf: IsoDate;
  readonly loadCalendar: CalendarLoader;
}): Promise<DepositValue | undefined> {
  const parsed = parseFixedRateTerms(options.terms, options.currency);
  if (!parsed.ok) return undefined;
  const { terms, calendar: reference } = parsed.value;
  const loaded =
    terms.dayCount === "bus_252" && reference !== null ? await options.loadCalendar(reference) : undefined;
  if (terms.dayCount === "bus_252" && reference !== null && loaded === undefined) return undefined;
  const accrued = calculateAccruedInterest({
    terms,
    calendar: loaded?.calendar ?? NO_HOLIDAYS_CALENDAR,
    asOf: options.asOf,
  });
  if (!accrued.ok) return undefined;
  return { principal: terms.principal, accruedInterest: accrued.value };
}
