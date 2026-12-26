// SPDX-License-Identifier: AGPL-3.0-only
import { Decimal } from "./decimal";
import { addDays, type IsoDate } from "./iso-date";
import { type Money } from "./money";
import { type DatedPrice } from "./unit-holding";

/** A split recorded this many days around the jump explains it: people may note another day's date. */
const SPLIT_DATE_TOLERANCE_DAYS = 7;

/** A change in price so large that it may come from a split nobody recorded. */
export type PossibleSplit = {
  /** The first day with the new price. */
  readonly date: IsoDate;
  readonly before: Money;
  readonly after: Money;
};

/**
 * The latest jump in automatic prices, after `since` and up to `asOf`, that at least doubles or halves the
 * price, unless a split is already recorded around it. Automatic prices come as they were quoted, so an
 * unrecorded split would look like a gain or a loss. It's only a question for the person: a price can also
 * move that much by itself.
 */
export function findPossibleSplit(input: {
  readonly prices: readonly DatedPrice[];
  readonly splitDates: readonly IsoDate[];
  readonly since: IsoDate;
  readonly asOf: IsoDate;
}): PossibleSplit | undefined {
  const quoted = input.prices
    .filter(({ isManual, date }) => !isManual && date <= input.asOf)
    .toSorted((a, b) => b.date.localeCompare(a.date));
  for (const [index, { date, price }] of quoted.entries()) {
    const previous = quoted[index + 1];
    if (previous === undefined || date <= input.since) return undefined;
    if (previous.price.amount.isZero() || price.amount.isZero()) continue;
    const change = price.amount.dividedBy(previous.price.amount);
    if (change.lessThan(2) && change.greaterThan(new Decimal("0.5"))) continue;
    const isRecorded = input.splitDates.some(
      (split) =>
        split >= addDays(previous.date, -SPLIT_DATE_TOLERANCE_DAYS) &&
        split <= addDays(date, SPLIT_DATE_TOLERANCE_DAYS),
    );
    if (!isRecorded) return { date, before: previous.price, after: price };
  }
  return undefined;
}
