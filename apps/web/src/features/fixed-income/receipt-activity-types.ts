// SPDX-License-Identifier: AGPL-3.0-only

/** Activity types whose amounts count as received against an expected payment; tax withheld counts too (ADR-0020). */
export const RECEIPT_ACTIVITY_TYPES = ["interest", "redemption", "tax_withholding"] as const;
