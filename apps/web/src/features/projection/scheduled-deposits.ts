// SPDX-License-Identifier: AGPL-3.0-only
import {
  Decimal,
  type FixedRateTerms,
  type IsoDate,
  type Money,
  type ScheduledHolding,
  type TenantId,
} from "@tego/core";

import { groupBy } from "../../server/group-by";
import { calculateHouseholdFractionByAccount } from "../accounts/owner-service";
import { type CalendarRepository } from "../fixed-income/calendar-repository";
import { loadDepositValuations } from "../fixed-income/returns-service";
import { type CoverageDependencies, type HouseholdCoverage } from "../insurance-coverage/coverage-service";
import { type NetWorthItem } from "../insurance-coverage/frozen-money";
import { isPaymentPaused } from "../resolutions/resolution-repository";
import { type ScheduledMonthData } from "./projection-data";

/** The household's part of a deposit or bond with payments ahead, in its own currency. */
export type ScheduledDeposit = {
  readonly today: Money;
  readonly holding: ScheduledHolding;
  readonly terms: FixedRateTerms;
  readonly fraction: Decimal;
};

/** What to do with an item of net worth when looking ahead. */
export type ScheduleOutcome =
  | { readonly kind: "scheduled"; readonly deposit: ScheduledDeposit }
  /** It has terms, but only late payments are left or none were generated: there's no date to count on. */
  | { readonly kind: "undated" }
  | { readonly kind: "without_terms" };

/** Finds what each deposit will pay, with the values and parts of net worth. Skip frozen money before asking. */
export async function loadDepositSchedules(
  { tenantId, asOf }: { readonly tenantId: TenantId; readonly asOf: IsoDate },
  coverage: HouseholdCoverage,
  dependencies: CoverageDependencies & { readonly calendar: CalendarRepository },
): Promise<(item: NetWorthItem) => ScheduleOutcome> {
  const [payments, owners, valuations] = await Promise.all([
    dependencies.calendar.listPayments(tenantId),
    dependencies.owners.listAccountOwners(tenantId),
    loadDepositValuations({ tenantId, asOf }, { ...dependencies, frozen: coverage.stopped }),
  ]);
  const fractions = calculateHouseholdFractionByAccount(owners);
  const valuationById = new Map(valuations.map(({ positionId, valuation }) => [positionId, valuation]));
  const aheadById = groupBy(
    payments.filter(
      (payment) =>
        payment.status === "expected" &&
        payment.dueDate > asOf &&
        !isPaymentPaused(coverage.stopped, payment),
    ),
    ({ positionId }) => positionId,
  );

  return ({ value: today, holding }) => {
    const position = holding === undefined ? undefined : coverage.positions.get(holding.positionId);
    if (holding === undefined || position?.instrument.valuationMode !== "accrual") {
      return { kind: "without_terms" };
    }
    const valuation = valuationById.get(holding.positionId);
    const ahead = aheadById.get(holding.positionId);
    if (valuation === undefined || ahead === undefined) return { kind: "undated" };
    const { terms } = valuation;
    const fraction = fractions.get(position.accountId) ?? new Decimal(1);
    return {
      kind: "scheduled",
      deposit: {
        today,
        terms,
        fraction,
        holding: {
          // Before it starts, net worth already counts its principal.
          valueOn: (date) =>
            date < terms.startDate || date === asOf ? today.amount : valuation.valueOn(date).times(fraction),
          payments: ahead.map(({ dueDate, unadjustedDate, kind, amount }) => ({
            // Some are paid a few days before they're earned.
            date: dueDate > unadjustedDate ? dueDate : unadjustedDate,
            kind,
            amount: amount.amount.times(fraction),
          })),
        },
      },
    };
  };
}

/** Decimals sent to the browser: far below a cent, and much shorter than exact ones. */
const SENT_DECIMALS = 8;
export const toSentAmount = (amount: Decimal): string => amount.toDecimalPlaces(SENT_DECIMALS).toFixed();

export function toSentMonths(
  months: readonly {
    readonly date: IsoDate;
    readonly held: Decimal;
    readonly principal: Decimal;
    readonly interest: Decimal;
  }[],
): readonly ScheduledMonthData[] {
  return months.map(({ date, held, principal, interest }) => ({
    date,
    held: toSentAmount(held),
    principal: toSentAmount(principal),
    interest: toSentAmount(interest),
  }));
}
