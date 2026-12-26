// SPDX-License-Identifier: AGPL-3.0-only
import { getMinorUnits } from "./currency";
import { Decimal } from "./decimal";
import { type CashflowPeriod } from "./fixed-income";
import { calculateDaysBetween, type IsoDate } from "./iso-date";
import { type CashflowKind, type CashflowStatus } from "./ledger-vocabulary";
import { assertSameCurrency, roundMoney, type Money } from "./money";

/** A payment the terms say is due, rounded to the currency's minor units (the persisted boundary). */
export type PlannedCashflow = {
  readonly kind: CashflowKind;
  readonly unadjustedDate: IsoDate;
  readonly dueDate: IsoDate;
  readonly amount: Money;
};

/** An expected payment as stored, with its reconciliation status and the hash of what generated it. */
export type StoredCashflow<Id extends string> = PlannedCashflow & {
  readonly id: Id;
  readonly status: CashflowStatus;
  readonly termsHash: string;
};

/** Statuses that mean money arrived; such rows are history and never rewritten. */
const SETTLED_STATUSES: ReadonlySet<CashflowStatus> = new Set(["paid", "partial"]);

/** Days after the due date when an unpaid payment stops being `late` and becomes `missed`. */
export const DEFAULT_MISSED_AFTER_DAYS = 30;

/**
 * Expected payments from a schedule: one coupon per period with interest (rounded half-even to minor units),
 * and the principal at maturity.
 */
export function planExpectedCashflows(schedule: readonly CashflowPeriod[]): PlannedCashflow[] {
  const planned: PlannedCashflow[] = [];
  for (const period of schedule) {
    const interest = roundMoney(period.interest);
    if (interest.amount.greaterThan(0)) {
      planned.push({
        kind: "coupon",
        unadjustedDate: period.accrualEnd,
        dueDate: period.paymentDate,
        amount: interest,
      });
    }
    if (period.principal.amount.greaterThan(0)) {
      planned.push({
        kind: "principal",
        unadjustedDate: period.accrualEnd,
        dueDate: period.paymentDate,
        amount: roundMoney(period.principal),
      });
    }
  }
  return planned;
}

/** Changes that bring stored expected payments in line with a new plan. */
export type CashflowDiff<Id extends string> = {
  readonly toInsert: readonly PlannedCashflow[];
  /** Rows whose dates or amount changed, or that are due again after being cancelled; status resets. */
  readonly toUpdate: readonly (PlannedCashflow & { readonly id: Id })[];
  readonly toCancel: readonly Id[];
};

function sameValues(stored: PlannedCashflow, planned: PlannedCashflow): boolean {
  return (
    stored.dueDate === planned.dueDate &&
    stored.amount.amount.equals(planned.amount.amount) &&
    stored.amount.currency === planned.amount.currency
  );
}

/**
 * Compares stored rows with a new plan, matching on kind and unadjusted date. Settled rows (`paid`,
 * `partial`) are never changed or cancelled: money that arrived is history. Re-running with an unchanged
 * plan and hash returns no changes.
 */
export function diffExpectedCashflows<Id extends string>(options: {
  readonly existing: readonly StoredCashflow<Id>[];
  readonly planned: readonly PlannedCashflow[];
  readonly termsHash: string;
}): CashflowDiff<Id> {
  const key = (row: PlannedCashflow) => `${row.kind}|${row.unadjustedDate}`;
  const existingByKey = new Map(options.existing.map((row) => [key(row), row]));
  const plannedKeys = new Set(options.planned.map(key));

  const toInsert: PlannedCashflow[] = [];
  const toUpdate: (PlannedCashflow & { readonly id: Id })[] = [];
  for (const planned of options.planned) {
    const stored = existingByKey.get(key(planned));
    if (stored === undefined) {
      toInsert.push(planned);
    } else if (
      !SETTLED_STATUSES.has(stored.status) &&
      (stored.status === "cancelled" ||
        stored.termsHash !== options.termsHash ||
        !sameValues(stored, planned))
    ) {
      toUpdate.push({ ...planned, id: stored.id });
    }
  }
  const toCancel = options.existing
    .filter(
      (row) => !plannedKeys.has(key(row)) && !SETTLED_STATUSES.has(row.status) && row.status !== "cancelled",
    )
    .map(({ id }) => id);
  return { toInsert, toUpdate, toCancel };
}

/**
 * Whether every payment already recorded still makes sense under a corrected plan (ADR-0031). Recorded rows
 * keep their amounts, so a correction doesn't fit when one is no longer due on its date, was only received in
 * part (what's missing was measured against the old amount), or returned a principal that now changes.
 */
export function canKeepRecordedPayments(options: {
  readonly existing: readonly Omit<StoredCashflow<string>, "id" | "termsHash">[];
  readonly planned: readonly PlannedCashflow[];
}): boolean {
  return options.existing
    .filter(({ status }) => SETTLED_STATUSES.has(status))
    .every((recorded) => {
      const planned = options.planned.find(
        ({ kind, unadjustedDate }) => kind === recorded.kind && unadjustedDate === recorded.unadjustedDate,
      );
      if (planned === undefined || recorded.status === "partial") return false;
      return recorded.kind === "coupon" || planned.amount.amount.equals(recorded.amount.amount);
    });
}

/**
 * Reconciliation status of an expected payment on `asOf`, from what was received against it (net of
 * reversals, including tax withheld). Within one minor unit counts as paid, to absorb bank rounding.
 *
 * @throws InvariantViolationError `currency_mismatch` if the amounts are in different currencies.
 */
export function classifyCashflowStatus(options: {
  readonly expected: Money;
  readonly received: Money;
  readonly dueDate: IsoDate;
  readonly asOf: IsoDate;
  readonly missedAfterDays?: number;
}): Exclude<CashflowStatus, "cancelled"> {
  const { expected, received, dueDate, asOf } = options;
  assertSameCurrency(expected, received);
  const tolerance = new Decimal(10).pow(-getMinorUnits(expected.currency));
  if (received.amount.greaterThanOrEqualTo(expected.amount.minus(tolerance))) return "paid";
  if (received.amount.greaterThan(0)) return "partial";
  if (asOf <= dueDate) return "expected";
  return calculateDaysBetween(dueDate, asOf) > (options.missedAfterDays ?? DEFAULT_MISSED_AFTER_DAYS)
    ? "missed"
    : "late";
}
