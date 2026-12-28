// SPDX-License-Identifier: AGPL-3.0-only
import { Decimal, type CurrencyCode, type IsoDate, type ScheduledMonth } from "@tego/core";

/** How far ahead a projection can go. */
export const PROJECTION_YEARS = [1, 5, 10, 20, 30] as const;

/** How far ahead retirement is looked for. */
export const RETIREMENT_YEARS = 50;

/** A month of `planScheduledMoney`, as sent to the browser. Plain decimals. */
export type ScheduledMonthData = {
  readonly date: IsoDate;
  readonly held: string;
  readonly principal: string;
  readonly interest: string;
};

/** Ready to calculate with again. */
export function readScheduledMonths(months: readonly ScheduledMonthData[]): readonly ScheduledMonth[] {
  return months.map(({ date, held, principal, interest }) => ({
    date,
    held: new Decimal(held),
    principal: new Decimal(principal),
    interest: new Decimal(interest),
  }));
}

/** Today's net worth split by how it's projected, and the deposits' schedule by month. Plain decimals. */
export type ProjectionData = {
  readonly currency: CurrencyCode;
  readonly growing: string;
  readonly property: string;
  readonly fixed: string;
  readonly months: readonly ScheduledMonthData[];
};
