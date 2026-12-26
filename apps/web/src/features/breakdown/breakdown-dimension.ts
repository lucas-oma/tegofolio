// SPDX-License-Identifier: AGPL-3.0-only
/** The ways of dividing what a household owns (ADR-0037 §5). */
export const BREAKDOWN_DIMENSIONS = ["type", "currency", "country", "institution", "coverage"] as const;

export type BreakdownDimension = (typeof BREAKDOWN_DIMENSIONS)[number];

/** The one in the page's address; by type if there's none or it isn't known. */
export function parseBreakdownDimension(value: unknown): BreakdownDimension {
  return BREAKDOWN_DIMENSIONS.find((dimension) => dimension === value) ?? "type";
}

/** Groups of money without an institution or country, or that a failed institution owes. */
export const BREAKDOWN_KEYS = {
  failed: "failed",
  noInstitution: "no_institution",
  noCountry: "no_country",
} as const;

/** What deposit insurance does for each part. */
export const COVERAGE_PARTS = [
  "covered",
  "own_covered",
  "uncovered",
  "netted",
  "claimed",
  "unknown",
  "not_applicable",
] as const;
export type CoveragePart = (typeof COVERAGE_PARTS)[number];
