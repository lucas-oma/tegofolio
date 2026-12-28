// SPDX-License-Identifier: AGPL-3.0-only
import { Decimal } from "./decimal";
import { addYears, type IsoDate } from "./iso-date";
import { type ScheduledMonth } from "./projection";
import { drawNormal, type RandomSource } from "./random";
import { type Rate } from "./rate";

const MONTHS_PER_YEAR = 12;

/** What a person assumes about working, stopping and the markets. Amounts of a year are in today's money. */
export type RetirementAssumptions = {
  /** Whole years from today until they stop working; 0 is now. */
  readonly yearsUntilRetirement: number;
  /** Whole years from today the money has to last, more than those until retirement. */
  readonly yearsToLast: number;
  readonly yearlySpending: Decimal;
  /** Once retired, such as a pension. */
  readonly yearlyIncome: Decimal;
  /** Until they stop working; it doesn't grow with prices. */
  readonly monthlySaving: Decimal;
  /** What the money that isn't in deposits earns in an average year. */
  readonly annualReturn: Rate;
  /** How far a normal year is from the average one: the standard deviation of a year's return. */
  readonly annualVolatility: Rate;
  readonly inflation: Rate;
};

/** The money left at the end of a year, in today's money: a bad, a middle and a good case. */
export type SimulatedYear = {
  readonly date: IsoDate;
  /** Only 1 of 10 futures had less. */
  readonly low: Decimal;
  readonly middle: Decimal;
  /** Only 1 of 10 had more. */
  readonly high: Decimal;
};

export type RetirementSimulation = {
  /** Today first. */
  readonly years: readonly SimulatedYear[];
  readonly runs: number;
  /** How many of them had money until the end. */
  readonly lastingRuns: number;
  /** When it ran out in the middle one of the futures where it did. */
  readonly typicalEnd: IsoDate | undefined;
};

/**
 * Tries many possible futures (ADR-0041 §5), a year at a time. Deposits pay what they agreed on their dates; the
 * rest earns a random return each year, on average the assumed one. What's spent is taken out when each year
 * starts, at that year's prices; payments and savings join when it ends. Equal inputs and seed give equal results.
 */
export function simulateRetirement(options: {
  /** Debts make `fixed` negative; property isn't part of it. */
  readonly start: { readonly growing: Decimal; readonly fixed: Decimal };
  /** From `planScheduledMoney`, today first, for all the years or until the last payment. */
  readonly months: readonly ScheduledMonth[];
  /** The end of each year: today first, then `yearsToLast` more. */
  readonly dates: readonly IsoDate[];
  readonly assumptions: RetirementAssumptions;
  readonly runs: number;
  readonly random: RandomSource;
}): RetirementSimulation {
  const { start, assumptions, dates, runs, random } = options;
  const { yearsUntilRetirement, monthlySaving, inflation } = assumptions;
  const deposits = groupByYear(options.months, dates.length);
  const priceLevels = dates.map((_, year) => inflation.plus(1).pow(year));
  const yearlyNeed = Decimal.max(assumptions.yearlySpending.minus(assumptions.yearlyIncome), 0);
  const yearlySaving = monthlySaving.times(MONTHS_PER_YEAR);
  const drawFactor = createReturnFactorSource(assumptions, random);

  const totalsByYear: Decimal[][] = dates.map(() => []);
  const ends: number[] = [];
  for (let run = 0; run < runs; run += 1) {
    let { growing } = start;
    let hasRunOut = false;
    totalsByYear[0]?.push(growing.plus(start.fixed).plus(deposits[0]?.held ?? 0));
    for (let year = 1; year < dates.length; year += 1) {
      // Drawn even when nothing is left, so that each run always uses the same numbers.
      const factor = drawFactor();
      if (hasRunOut) {
        totalsByYear[year]?.push(new Decimal(0));
        continue;
      }
      const isRetired = year > yearsUntilRetirement;
      if (isRetired) {
        growing = growing.minus(yearlyNeed.times(priceLevels[year - 1] ?? 1));
        const left = growing.plus(start.fixed).plus(deposits[year - 1]?.held ?? 0);
        if (left.isNegative()) {
          hasRunOut = true;
          ends.push(year - 1);
          totalsByYear[year]?.push(new Decimal(0));
          continue;
        }
      }
      // Below zero, it's spent before a deposit pays: it neither earns nor costs anything.
      if (growing.isPositive()) growing = growing.times(factor);
      growing = growing.plus(deposits[year]?.received ?? 0).plus(isRetired ? 0 : yearlySaving);
      totalsByYear[year]?.push(growing.plus(start.fixed).plus(deposits[year]?.held ?? 0));
    }
  }

  ends.sort((a, b) => a - b);
  return {
    years: totalsByYear.flatMap((totals, year) => {
      const date = dates[year];
      if (date === undefined) return [];
      const sorted = totals.sort((a, b) => a.comparedTo(b));
      const at = (fraction: number) =>
        (sorted[Math.round((sorted.length - 1) * fraction)] ?? new Decimal(0)).dividedBy(
          priceLevels[year] ?? 1,
        );
      return [{ date, low: at(0.1), middle: at(0.5), high: at(0.9) }];
    }),
    runs,
    lastingRuns: runs - ends.length,
    typicalEnd: dates[ends[Math.floor((ends.length - 1) / 2)] ?? -1],
  };
}

/**
 * Turns calendar years into the whole years from today that a simulation needs, to the nearest: until
 * `retirementYear` starts, and until `lastYear` ends. There's always at least one year to last.
 */
export function planRetirementYears(options: {
  readonly asOf: IsoDate;
  readonly retirementYear: number;
  readonly lastYear: number;
}): {
  readonly yearsUntilRetirement: number;
  readonly yearsToLast: number;
  /** For `simulateRetirement`. */
  readonly dates: readonly IsoDate[];
} {
  const { asOf, retirementYear, lastYear } = options;
  const currentMonth = Number(asOf.slice(0, 4)) * MONTHS_PER_YEAR + Number(asOf.slice(5, 7)) - 1;
  const countUntilStartOf = (year: number) =>
    Math.round((year * MONTHS_PER_YEAR - currentMonth) / MONTHS_PER_YEAR);
  const yearsUntilRetirement = Math.max(countUntilStartOf(retirementYear), 0);
  const yearsToLast = Math.max(countUntilStartOf(lastYear + 1), yearsUntilRetirement + 1);
  return {
    yearsUntilRetirement,
    yearsToLast,
    dates: Array.from({ length: yearsToLast + 1 }, (_, year) => addYears(asOf, year)),
  };
}

/** What deposits hold at the end of each year, and what they paid during it. Nothing after the last month. */
function groupByYear(months: readonly ScheduledMonth[], years: number) {
  return Array.from({ length: years }, (_, year) => {
    const end = year * MONTHS_PER_YEAR;
    const paid = year === 0 ? [] : months.slice(end - MONTHS_PER_YEAR + 1, end + 1);
    return {
      held: (months[end] ?? months.at(-1))?.held ?? new Decimal(0),
      received: paid.reduce(
        (sum, { principal, interest }) => sum.plus(principal).plus(interest),
        new Decimal(0),
      ),
    };
  });
}

/**
 * What 1 becomes in a random year. Its logarithm is normal, so it's never below zero, and it's set so that the
 * average and the deviation are the assumed ones.
 */
function createReturnFactorSource(
  { annualReturn, annualVolatility }: RetirementAssumptions,
  random: RandomSource,
): () => Decimal {
  const average = annualReturn.plus(1);
  if (annualVolatility.isZero()) return () => average;
  const variance = Math.log(1 + annualVolatility.dividedBy(average).pow(2).toNumber());
  const center = Math.log(average.toNumber()) - variance / 2;
  const deviation = Math.sqrt(variance);
  // A random rate, not money: the ledger's rule about binary numbers is about amounts.
  return () => new Decimal(Math.exp(center + deviation * drawNormal(random)));
}
