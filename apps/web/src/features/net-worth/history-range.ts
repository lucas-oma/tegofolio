// SPDX-License-Identifier: AGPL-3.0-only

/** How far back net worth over time goes, in months. */
export const MONTHS_BY_HISTORY_RANGE = { oneYear: 12, fiveYears: 60 } as const;

export type HistoryRange = keyof typeof MONTHS_BY_HISTORY_RANGE;

export const HISTORY_RANGES = ["oneYear", "fiveYears"] as const satisfies readonly HistoryRange[];

/** The range in the page's address; one year if there's none or it isn't known. */
export function parseHistoryRange(value: unknown): HistoryRange {
  return HISTORY_RANGES.find((range) => range === value) ?? "oneYear";
}
