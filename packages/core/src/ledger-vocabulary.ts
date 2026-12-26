// SPDX-License-Identifier: AGPL-3.0-only

/*
 * Vocabularies of the ledger (ADR-0016). The database CHECK constraints are generated from these same
 * lists, so code and schema can't disagree.
 */

/** What kind of relationship an account is. */
export const ACCOUNT_KINDS = [
  "bank",
  "brokerage",
  "exchange",
  "wallet",
  "cooperative",
  "cash",
  "other",
] as const;
export type AccountKind = (typeof ACCOUNT_KINDS)[number];

/** How an account is tracked (ADR-0009): balances only, or full history. */
export const TRACKING_MODES = ["holdings", "transactions"] as const;
export type TrackingMode = (typeof TRACKING_MODES)[number];

/** How a share of an account is expressed. */
export const SHARE_TYPES = ["equal", "percent", "amount"] as const;
export type ShareType = (typeof SHARE_TYPES)[number];

/** How an instrument is valued (ADR-0009). */
export const VALUATION_MODES = ["accrual", "manual_price", "market_price"] as const;
export type ValuationMode = (typeof VALUATION_MODES)[number];

/** Where a claim ranks if the issuer fails (subordinated debt absorbs losses first). */
export const SENIORITIES = ["deposit", "senior", "subordinated", "sovereign"] as const;
export type Seniority = (typeof SENIORITIES)[number];

/** Lifecycle of an institution, as published by regulators or marked by a household. */
export const INSTITUTION_STATUSES = [
  "active",
  "under_regularization",
  "intervened",
  "in_resolution",
  "in_liquidation",
  "closed",
  "merged",
] as const;
export type InstitutionStatus = (typeof INSTITUTION_STATUSES)[number];

/** Ledger entry types. Liabilities, valuables and real estate are instrument types, not activities. */
export const ACTIVITY_TYPES = [
  "deposit",
  "withdrawal",
  "buy",
  "sell",
  "split",
  "interest",
  "dividend",
  "fee",
  "tax_withholding",
  "transfer_in",
  "transfer_out",
  "redemption",
  "insurance_payout",
  "claim_recovery",
  "write_down",
] as const;
export type ActivityType = (typeof ACTIVITY_TYPES)[number];

/** What an expected payment is. */
export const CASHFLOW_KINDS = ["coupon", "principal"] as const;
export type CashflowKind = (typeof CASHFLOW_KINDS)[number];

/** Type guard for stored cashflow kinds. */
export function isCashflowKind(value: string): value is CashflowKind {
  return CASHFLOW_KINDS.some((kind) => kind === value);
}

/** Reconciliation state of an expected payment. */
export const CASHFLOW_STATUSES = ["expected", "paid", "partial", "late", "missed", "cancelled"] as const;
export type CashflowStatus = (typeof CASHFLOW_STATUSES)[number];

/** Type guard for stored cashflow statuses. */
export function isCashflowStatus(value: string): value is CashflowStatus {
  return CASHFLOW_STATUSES.some((status) => status === value);
}

/** Who a payout stage reaches, by their debts at the failed institution (ADR-0028 §5). */
export const PAYOUT_DEBT_TREATMENTS = ["ignored", "overdue_deducted", "debtors_excluded"] as const;
export type PayoutDebtTreatment = (typeof PAYOUT_DEBT_TREATMENTS)[number];

/** Where a balance snapshot came from. */
export const SNAPSHOT_SOURCES = ["manual", "import"] as const;
export type SnapshotSource = (typeof SNAPSHOT_SOURCES)[number];
