// SPDX-License-Identifier: AGPL-3.0-only
import {
  ACCOUNT_KINDS,
  ACTIVITY_TYPES,
  ALERT_RULES,
  CASHFLOW_KINDS,
  CASHFLOW_STATUSES,
  DEFAULT_ALERT_THRESHOLDS,
  DEPOSIT_PURPOSES,
  DEPOSITOR_EXCLUSIONS,
  INSTITUTION_STATUSES,
  INSTITUTION_TYPES,
  INSTRUMENT_TYPES,
  PAYOUT_DEBT_TREATMENTS,
  SENIORITIES,
  SHARE_TYPES,
  SNAPSHOT_SOURCES,
  TRACKING_MODES,
  VALUATION_MODES,
} from "@tego/core";
import { sql } from "drizzle-orm";
import {
  boolean,
  char,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  type AnyPgColumn,
} from "drizzle-orm/pg-core";

import { checkDateRange, checkInValues } from "../check-values";
import {
  businessDateColumn,
  currencyCheck,
  currencyColumn,
  idColumn,
  moneyAmountColumn,
  tenantIdColumn,
  timestampColumns,
} from "../columns";
import { tenants, users } from "./auth";
import { insuranceSchemes, jurisdictions } from "./reference-data";

/*
 * The ledger (ADR-0016). Tenant-owned tables have `tenant_id NOT NULL` with an index starting with it.
 * Three tables mix shared rows (no tenant) and household rows (rule 1); CHECKs keep them consistent.
 */

const tenantReference = () => tenantIdColumn().references(() => tenants.id, { onDelete: "cascade" });
const optionalTenantReference = () => text().references(() => tenants.id, { onDelete: "cascade" });
const deletedAt = () => timestamp({ withTimezone: true });

/** People whose assets are tracked; one is created for the owner at sign-up. */
export const householdMembers = pgTable(
  "household_members",
  {
    id: idColumn(),
    tenantId: tenantReference(),
    displayName: text().notNull(),
    /** Only to know limits that depend on age, if they said it. */
    birthYear: integer(),
    userId: text().references(() => users.id, { onDelete: "set null" }),
    ...timestampColumns(),
    deletedAt: deletedAt(),
  },
  (table) => [
    check("household_members_birth_year_check", sql`${table.birthYear} between 1900 and 2200`),
    index("household_members_tenant_id_idx").on(table.tenantId),
    unique("household_members_tenant_id_user_id_unique").on(table.tenantId, table.userId),
  ],
);

/** Banks, finance companies, cooperatives, brokers: shared (from packs) or added by a household. */
export const institutions = pgTable(
  "institutions",
  {
    id: idColumn(),
    origin: text().notNull(),
    tenantId: optionalTenantReference(),
    jurisdictionCode: text()
      .notNull()
      .references(() => jurisdictions.code),
    /** Id inside the pack (`origin = 'pack'` only). */
    packKey: text(),
    name: text().notNull(),
    type: text().notNull(),
    regulator: text(),
    groupKey: text(),
    /** Cache of the latest official status; household views use institution_status_events. */
    status: text().notNull().default("active"),
    successorInstitutionId: uuid().references((): AnyPgColumn => institutions.id),
    ...timestampColumns(),
    deletedAt: deletedAt(),
  },
  (table) => [
    checkInValues("institutions_origin_check", table.origin, ["pack", "user"]),
    check(
      "institutions_origin_tenant_check",
      sql`(${table.origin} = 'pack' and ${table.tenantId} is null and ${table.packKey} is not null) or (${table.origin} = 'user' and ${table.tenantId} is not null and ${table.packKey} is null)`,
    ),
    checkInValues("institutions_type_check", table.type, INSTITUTION_TYPES),
    checkInValues("institutions_status_check", table.status, INSTITUTION_STATUSES),
    unique("institutions_jurisdiction_code_pack_key_unique").on(table.jurisdictionCode, table.packKey),
    index("institutions_tenant_id_idx").on(table.tenantId),
  ],
);

/** Status history: official (no tenant) or household-only (ADR-0016 rule 2). */
export const institutionStatusEvents = pgTable(
  "institution_status_events",
  {
    id: idColumn(),
    institutionId: uuid()
      .notNull()
      .references(() => institutions.id, { onDelete: "cascade" }),
    tenantId: optionalTenantReference(),
    status: text().notNull(),
    effectiveDate: businessDateColumn().notNull(),
    source: jsonb().notNull().default({}),
    recordedBy: text().references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    /** Set when the marking is undone; retracted events stay in the history but no longer count. */
    retractedAt: timestamp({ withTimezone: true }),
    retractedBy: text().references(() => users.id, { onDelete: "set null" }),
  },
  (table) => [
    checkInValues("institution_status_events_status_check", table.status, INSTITUTION_STATUSES),
    check(
      "institution_status_events_retraction_check",
      sql`${table.retractedBy} is null or ${table.retractedAt} is not null`,
    ),
    index("institution_status_events_institution_id_effective_date_idx").on(
      table.institutionId,
      table.effectiveDate,
    ),
    index("institution_status_events_tenant_id_idx").on(table.tenantId),
  ],
);

/**
 * What is known about a failure beyond its `in_resolution` status event, which holds the institution, date,
 * source, author and retraction (ADR-0028 §2). Official (no tenant) or household-only, like its event.
 */
export const resolutionEvents = pgTable(
  "resolution_events",
  {
    id: idColumn(),
    tenantId: optionalTenantReference(),
    statusEventId: uuid()
      .notNull()
      .references(() => institutionStatusEvents.id, { onDelete: "cascade" }),
    /** The institution that takes over the deposits, if there is one. */
    acquirerInstitutionId: uuid().references(() => institutions.id),
    ...timestampColumns(),
  },
  (table) => [
    unique("resolution_events_status_event_id_unique").on(table.statusEventId),
    index("resolution_events_tenant_id_idx").on(table.tenantId),
  ],
);

/** Exchange rates the authority sets for a failure's payouts. */
export const resolutionExchangeRates = pgTable(
  "resolution_exchange_rates",
  {
    id: idColumn(),
    tenantId: optionalTenantReference(),
    resolutionEventId: uuid()
      .notNull()
      .references(() => resolutionEvents.id, { onDelete: "cascade" }),
    base: currencyColumn().notNull(),
    quote: currencyColumn().notNull(),
    /** 1 unit of `base` = `rate` units of `quote`. */
    rate: moneyAmountColumn().notNull(),
    ...timestampColumns(),
  },
  (table) => [
    currencyCheck("resolution_exchange_rates_base_check", table.base),
    currencyCheck("resolution_exchange_rates_quote_check", table.quote),
    check("resolution_exchange_rates_rate_check", sql`${table.rate} > 0`),
    check("resolution_exchange_rates_distinct_currencies_check", sql`${table.base} <> ${table.quote}`),
    unique("resolution_exchange_rates_event_base_quote_unique").on(
      table.resolutionEventId,
      table.base,
      table.quote,
    ),
    index("resolution_exchange_rates_tenant_id_idx").on(table.tenantId),
  ],
);

/**
 * A step in which the authority pays depositors (ADR-0028 §5): official (no tenant) or added by a household,
 * even to an official failure. Stages are announced one at a time and change, so they're only a guide: a
 * payment never needs one.
 */
export const resolutionPayoutStages = pgTable(
  "resolution_payout_stages",
  {
    id: idColumn(),
    tenantId: optionalTenantReference(),
    resolutionEventId: uuid()
      .notNull()
      .references(() => resolutionEvents.id, { onDelete: "cascade" }),
    payableOn: businessDateColumn().notNull(),
    /** The most each person gets in total by the end of this stage, earlier ones included. */
    cumulativeCeiling: moneyAmountColumn().notNull(),
    currency: currencyColumn().notNull(),
    /** Only for people with up to this balance at the institution. */
    maximumBalance: moneyAmountColumn(),
    debtTreatment: text().notNull().default("ignored"),
    source: jsonb().notNull().default({}),
    ...timestampColumns(),
  },
  (table) => [
    currencyCheck("resolution_payout_stages_currency_check", table.currency),
    checkInValues(
      "resolution_payout_stages_debt_treatment_check",
      table.debtTreatment,
      PAYOUT_DEBT_TREATMENTS,
    ),
    check(
      "resolution_payout_stages_amounts_check",
      sql`${table.cumulativeCeiling} > 0 and (${table.maximumBalance} is null or ${table.maximumBalance} > 0)`,
    ),
    index("resolution_payout_stages_resolution_event_id_payable_on_idx").on(
      table.resolutionEventId,
      table.payableOn,
    ),
    index("resolution_payout_stages_tenant_id_idx").on(table.tenantId),
  ],
);

/**
 * How a household confirmed that a failure split its money (ADR-0028 §4). It points at the institution, not
 * the event, so an official event arriving after the household's own doesn't orphan it.
 */
export const resolutionSettlements = pgTable(
  "resolution_settlements",
  {
    id: idColumn(),
    tenantId: tenantReference(),
    institutionId: uuid()
      .notNull()
      .references(() => institutions.id),
    resolutionDate: businessDateColumn().notNull(),
    /** The scheme and exact rules behind the proposed split; `null` when no scheme covers the money. */
    schemeId: text().references(() => insuranceSchemes.id),
    rulesHash: text(),
    confirmedBy: text().references(() => users.id, { onDelete: "set null" }),
    /** Set when it's undone; it stays in the history but no longer counts. */
    undoneAt: timestamp({ withTimezone: true }),
    undoneBy: text().references(() => users.id, { onDelete: "set null" }),
    ...timestampColumns(),
  },
  (table) => [
    check(
      "resolution_settlements_rules_check",
      sql`(${table.schemeId} is null) = (${table.rulesHash} is null)`,
    ),
    check(
      "resolution_settlements_undo_check",
      sql`${table.undoneBy} is null or ${table.undoneAt} is not null`,
    ),
    uniqueIndex("resolution_settlements_tenant_id_institution_id_active_unique")
      .on(table.tenantId, table.institutionId)
      .where(sql`${table.undoneAt} is null`),
  ],
);

/** One person's part of a settlement, as the household confirmed it, per currency. */
export const resolutionSettlementShares = pgTable(
  "resolution_settlement_shares",
  {
    id: idColumn(),
    tenantId: tenantReference(),
    settlementId: uuid()
      .notNull()
      .references(() => resolutionSettlements.id, { onDelete: "cascade" }),
    householdMemberId: uuid()
      .notNull()
      .references(() => householdMembers.id),
    currency: currencyColumn().notNull(),
    /** What the insurance owes. */
    insuredAmount: moneyAmountColumn().notNull(),
    /** What paid off the person's debts there. */
    nettedAmount: moneyAmountColumn().notNull(),
    /** What's left to claim in the liquidation. */
    claimAmount: moneyAmountColumn().notNull(),
    ...timestampColumns(),
  },
  (table) => [
    currencyCheck("resolution_settlement_shares_currency_check", table.currency),
    check(
      "resolution_settlement_shares_amounts_check",
      sql`${table.insuredAmount} >= 0 and ${table.nettedAmount} >= 0 and ${table.claimAmount} >= 0`,
    ),
    unique("resolution_settlement_shares_settlement_member_currency_unique").on(
      table.settlementId,
      table.householdMemberId,
      table.currency,
    ),
    index("resolution_settlement_shares_tenant_id_idx").on(table.tenantId),
  ],
);

/** An account or relationship at an institution, or cash at home (no institution). */
export const accounts = pgTable(
  "accounts",
  {
    id: idColumn(),
    tenantId: tenantReference(),
    institutionId: uuid().references(() => institutions.id),
    name: text().notNull(),
    kind: text().notNull(),
    trackingMode: text().notNull().default("holdings"),
    /** Scheme ownership category (e.g. FDIC single/joint), when the scheme has categories. */
    ownershipCategory: text(),
    /** A pack's plan type (e.g. an individual retirement account), when it has a yearly limit (ADR-0041 §6). */
    planType: text(),
    ...timestampColumns(),
    deletedAt: deletedAt(),
  },
  (table) => [
    checkInValues("accounts_kind_check", table.kind, ACCOUNT_KINDS),
    checkInValues("accounts_tracking_mode_check", table.trackingMode, TRACKING_MODES),
    index("accounts_tenant_id_idx").on(table.tenantId),
    index("accounts_institution_id_idx").on(table.institutionId),
  ],
);

/**
 * Who owns an account and in what share: a household member, or someone outside the household known only by
 * name (ADR-0027). Only the members' shares count toward the household's net worth.
 */
export const accountOwners = pgTable(
  "account_owners",
  {
    id: idColumn(),
    tenantId: tenantReference(),
    accountId: uuid()
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    householdMemberId: uuid().references(() => householdMembers.id),
    externalName: text(),
    shareType: text().notNull().default("equal"),
    shareValue: moneyAmountColumn(),
    ...timestampColumns(),
  },
  (table) => [
    check(
      "account_owners_owner_check",
      sql`(${table.householdMemberId} is null) <> (${table.externalName} is null) and (${table.externalName} is null or btrim(${table.externalName}) <> '')`,
    ),
    checkInValues("account_owners_share_type_check", table.shareType, SHARE_TYPES),
    check(
      "account_owners_share_value_check",
      sql`(${table.shareType} = 'equal' and ${table.shareValue} is null) or (${table.shareType} = 'percent' and ${table.shareValue} > 0 and ${table.shareValue} <= 100) or (${table.shareType} = 'amount' and ${table.shareValue} > 0)`,
    ),
    unique("account_owners_account_id_household_member_id_unique").on(
      table.accountId,
      table.householdMemberId,
    ),
    unique("account_owners_account_id_external_name_unique").on(table.accountId, table.externalName),
    index("account_owners_tenant_id_idx").on(table.tenantId),
  ],
);

/**
 * Protection a household defines itself, such as a private policy (ADR-0030). It applies to what official
 * coverage leaves out, in the order added, and is always shown apart. New terms are a new row, not a version.
 */
export const householdSchemes = pgTable(
  "household_schemes",
  {
    id: idColumn(),
    tenantId: tenantReference(),
    name: text().notNull(),
    /** Who guarantees it: someone by name, or an institution Tego knows. */
    guarantorName: text(),
    guarantorInstitutionId: uuid().references(() => institutions.id),
    /** Of its limit, or of its results when it has none. */
    currency: currencyColumn().notNull(),
    effectiveFrom: businessDateColumn().notNull(),
    effectiveTo: businessDateColumn(),
    /** A complete scheme version, in the same format as a pack's. */
    rules: jsonb().notNull(),
    rulesHash: text().notNull(),
    source: jsonb().notNull().default({}),
    createdBy: text().references(() => users.id, { onDelete: "set null" }),
    ...timestampColumns(),
    deletedAt: deletedAt(),
  },
  (table) => [
    check("household_schemes_name_check", sql`btrim(${table.name}) <> ''`),
    check(
      "household_schemes_guarantor_check",
      sql`${table.guarantorName} is null or (${table.guarantorInstitutionId} is null and btrim(${table.guarantorName}) <> '')`,
    ),
    currencyCheck("household_schemes_currency_check", table.currency),
    checkDateRange("household_schemes_effective_range_check", table.effectiveFrom, table.effectiveTo),
    index("household_schemes_tenant_id_idx").on(table.tenantId),
  ],
);

/** Where a household's own coverage applies: a whole institution or one account. */
export const householdSchemeAssignments = pgTable(
  "household_scheme_assignments",
  {
    id: idColumn(),
    tenantId: tenantReference(),
    householdSchemeId: uuid()
      .notNull()
      .references(() => householdSchemes.id, { onDelete: "cascade" }),
    institutionId: uuid().references(() => institutions.id),
    accountId: uuid().references(() => accounts.id),
    ...timestampColumns(),
  },
  (table) => [
    check(
      "household_scheme_assignments_target_check",
      sql`(${table.institutionId} is null) <> (${table.accountId} is null)`,
    ),
    unique("household_scheme_assignments_scheme_institution_unique").on(
      table.householdSchemeId,
      table.institutionId,
    ),
    unique("household_scheme_assignments_scheme_account_unique").on(table.householdSchemeId, table.accountId),
    index("household_scheme_assignments_tenant_id_idx").on(table.tenantId),
  ],
);

/** Household members whose deposits at an institution its insurance scheme excludes (e.g. its directors). */
export const depositorExclusions = pgTable(
  "depositor_exclusions",
  {
    id: idColumn(),
    tenantId: tenantReference(),
    householdMemberId: uuid()
      .notNull()
      .references(() => householdMembers.id, { onDelete: "cascade" }),
    institutionId: uuid()
      .notNull()
      .references(() => institutions.id, { onDelete: "cascade" }),
    exclusion: text().notNull(),
    ...timestampColumns(),
  },
  (table) => [
    checkInValues("depositor_exclusions_exclusion_check", table.exclusion, DEPOSITOR_EXCLUSIONS),
    unique("depositor_exclusions_member_institution_exclusion_unique").on(
      table.householdMemberId,
      table.institutionId,
      table.exclusion,
    ),
    index("depositor_exclusions_tenant_id_institution_id_idx").on(table.tenantId, table.institutionId),
  ],
);

/** What a position is: a term deposit with its terms, a savings account, a bond… */
export const instruments = pgTable(
  "instruments",
  {
    id: idColumn(),
    tenantId: tenantReference(),
    instrumentType: text().notNull(),
    aliasKey: text(),
    aliasJurisdictionCode: text().references(() => jurisdictions.code),
    name: text().notNull(),
    currency: currencyColumn().notNull(),
    issuerInstitutionId: uuid().references(() => institutions.id),
    seniority: text(),
    valuationMode: text().notNull(),
    /** Terms validated per instrument type (fixed-income schema defined in step 1.3). */
    terms: jsonb().notNull().default({}),
    termsVersion: integer().notNull().default(1),
    startDate: businessDateColumn(),
    maturityDate: businessDateColumn(),
    isin: text(),
    /** How a market identifies it, e.g. a share's ticker. */
    symbol: text(),
    /** The provider its symbol belongs to and its prices come from; without one, prices are typed. */
    priceSource: text(),
    /** The last day that provider was asked, even if it had no price. */
    priceCheckedOn: businessDateColumn(),
    /** Country it's counted under when dividing net worth, chosen by the person (ISO 3166-1 alpha-2). */
    countryCode: char({ length: 2 }),
    ...timestampColumns(),
    deletedAt: deletedAt(),
  },
  (table) => [
    checkInValues("instruments_instrument_type_check", table.instrumentType, INSTRUMENT_TYPES),
    checkInValues("instruments_valuation_mode_check", table.valuationMode, VALUATION_MODES),
    check(
      "instruments_seniority_check",
      sql`${table.seniority} is null or ${table.seniority} in (${sql.raw(SENIORITIES.map((value) => `'${value}'`).join(", "))})`,
    ),
    check(
      "instruments_alias_check",
      sql`(${table.aliasKey} is null) = (${table.aliasJurisdictionCode} is null)`,
    ),
    currencyCheck("instruments_currency_check", table.currency),
    check("instruments_symbol_check", sql`${table.symbol} is null or btrim(${table.symbol}) <> ''`),
    check(
      "instruments_price_source_check",
      sql`${table.priceSource} is null or (${table.symbol} is not null and ${table.priceSource} <> 'manual' and ${table.valuationMode} = 'market_price')`,
    ),
    check(
      "instruments_country_code_check",
      sql`${table.countryCode} is null or ${table.countryCode} ~ '^[A-Z]{2}$'`,
    ),
    checkDateRange("instruments_maturity_date_check", table.startDate, table.maturityDate),
    index("instruments_tenant_id_idx").on(table.tenantId),
    index("instruments_tenant_id_maturity_date_idx").on(table.tenantId, table.maturityDate),
  ],
);

/** A holding of one instrument in one account. */
export const positions = pgTable(
  "positions",
  {
    id: idColumn(),
    tenantId: tenantReference(),
    accountId: uuid()
      .notNull()
      .references(() => accounts.id),
    instrumentId: uuid()
      .notNull()
      .references(() => instruments.id),
    openedOn: businessDateColumn().notNull(),
    closedOn: businessDateColumn(),
    rolloverOfPositionId: uuid().references((): AnyPgColumn => positions.id),
    transferredFromPositionId: uuid().references((): AnyPgColumn => positions.id),
    isSecondaryMarketAcquisition: boolean().notNull().default(false),
    /** The settlement that closed it, if its institution failed (ADR-0028 §4). */
    closedBySettlementId: uuid().references((): AnyPgColumn => resolutionSettlements.id),
    /** The settlement that opened it: a claim, or what's left of a debt. */
    openedBySettlementId: uuid().references((): AnyPgColumn => resolutionSettlements.id),
    /** Set when the deposit's purpose may be covered in full by its scheme (ADR-0027). */
    depositPurpose: text(),
    /** Last business date its expected cashflows were synced and reconciled (ADR-0020). */
    cashflowsReconciledOn: businessDateColumn(),
    ...timestampColumns(),
    deletedAt: deletedAt(),
  },
  (table) => [
    checkInValues("positions_deposit_purpose_check", table.depositPurpose, DEPOSIT_PURPOSES),
    checkDateRange("positions_closed_on_check", table.openedOn, table.closedOn),
    check(
      "positions_closed_by_settlement_check",
      sql`${table.closedBySettlementId} is null or ${table.closedOn} is not null`,
    ),
    index("positions_closed_by_settlement_id_idx").on(table.closedBySettlementId),
    index("positions_opened_by_settlement_id_idx").on(table.openedBySettlementId),
    index("positions_tenant_id_account_id_idx").on(table.tenantId, table.accountId),
    index("positions_instrument_id_idx").on(table.instrumentId),
    index("positions_cashflows_reconciled_on_idx").on(table.cashflowsReconciledOn, table.id),
  ],
);

/** Balances-only tracking: what a position was worth on a date (ADR-0009). */
export const holdingsSnapshots = pgTable(
  "holdings_snapshots",
  {
    id: idColumn(),
    tenantId: tenantReference(),
    positionId: uuid()
      .notNull()
      .references(() => positions.id, { onDelete: "cascade" }),
    asOfDate: businessDateColumn().notNull(),
    /**
     * What it was worth without interest. For something counted in units: what they cost, `null` if unknown.
     */
    principalAmount: moneyAmountColumn(),
    accruedInterestAmount: moneyAmountColumn(),
    /** For a debt: the part past due. `null` when it's up to date. */
    overdueAmount: moneyAmountColumn(),
    currency: currencyColumn().notNull(),
    /** Units held, for shares, funds and coins (ADR-0037 §2). */
    quantity: moneyAmountColumn(),
    source: text().notNull().default("manual"),
    ...timestampColumns(),
  },
  (table) => [
    checkInValues("holdings_snapshots_source_check", table.source, SNAPSHOT_SOURCES),
    currencyCheck("holdings_snapshots_currency_check", table.currency),
    check("holdings_snapshots_principal_amount_check", sql`${table.principalAmount} >= 0`),
    check(
      "holdings_snapshots_quantity_check",
      sql`(${table.quantity} is null or ${table.quantity} >= 0) and (${table.principalAmount} is not null or ${table.quantity} is not null)`,
    ),
    check(
      "holdings_snapshots_accrued_interest_amount_check",
      sql`${table.accruedInterestAmount} is null or ${table.accruedInterestAmount} >= 0`,
    ),
    check(
      "holdings_snapshots_overdue_amount_check",
      sql`${table.overdueAmount} is null or (${table.overdueAmount} >= 0 and ${table.overdueAmount} <= ${table.principalAmount})`,
    ),
    unique("holdings_snapshots_position_id_as_of_date_unique").on(table.positionId, table.asOfDate),
    index("holdings_snapshots_tenant_id_idx").on(table.tenantId),
  ],
);

/** Exchange rates: provider rows are shared; manual rows belong to one household. */
export const fxRates = pgTable(
  "fx_rates",
  {
    id: idColumn(),
    origin: text().notNull(),
    tenantId: optionalTenantReference(),
    /** Provider id (e.g. `frankfurter_bcp`) or `manual`. */
    source: text().notNull(),
    base: currencyColumn().notNull(),
    quote: currencyColumn().notNull(),
    /** The date the rate applies to, as reported by the source. */
    rateDate: businessDateColumn().notNull(),
    /** 1 unit of `base` = `rate` units of `quote`. */
    rate: moneyAmountColumn().notNull(),
    ...timestampColumns(),
  },
  (table) => [
    checkInValues("fx_rates_origin_check", table.origin, ["provider", "manual"]),
    check(
      "fx_rates_origin_tenant_check",
      sql`(${table.origin} = 'provider' and ${table.tenantId} is null and ${table.source} <> 'manual') or (${table.origin} = 'manual' and ${table.tenantId} is not null and ${table.source} = 'manual')`,
    ),
    currencyCheck("fx_rates_base_check", table.base),
    currencyCheck("fx_rates_quote_check", table.quote),
    check("fx_rates_rate_check", sql`${table.rate} > 0`),
    check("fx_rates_distinct_currencies_check", sql`${table.base} <> ${table.quote}`),
    unique("fx_rates_tenant_id_source_base_quote_rate_date_unique")
      .on(table.tenantId, table.source, table.base, table.quote, table.rateDate)
      .nullsNotDistinct(),
    index("fx_rates_base_quote_rate_date_idx").on(table.base, table.quote, table.rateDate),
  ],
);

/** Payments the instrument terms say are due. */
export const expectedCashflows = pgTable(
  "expected_cashflows",
  {
    id: idColumn(),
    tenantId: tenantReference(),
    positionId: uuid()
      .notNull()
      .references(() => positions.id, { onDelete: "cascade" }),
    kind: text().notNull(),
    unadjustedDate: businessDateColumn().notNull(),
    dueDate: businessDateColumn().notNull(),
    amount: moneyAmountColumn().notNull(),
    currency: currencyColumn().notNull(),
    status: text().notNull().default("expected"),
    /** Hash of the terms that generated this row, so regeneration is idempotent. */
    termsHash: text().notNull(),
    ...timestampColumns(),
  },
  (table) => [
    checkInValues("expected_cashflows_kind_check", table.kind, CASHFLOW_KINDS),
    checkInValues("expected_cashflows_status_check", table.status, CASHFLOW_STATUSES),
    currencyCheck("expected_cashflows_currency_check", table.currency),
    check("expected_cashflows_amount_check", sql`${table.amount} >= 0`),
    unique("expected_cashflows_position_id_kind_unadjusted_date_unique").on(
      table.positionId,
      table.kind,
      table.unadjustedDate,
    ),
    index("expected_cashflows_tenant_id_due_date_idx").on(table.tenantId, table.dueDate),
  ],
);

/**
 * What one unit was worth on a date (ADR-0037 §3): from a source and shared, by symbol, or typed by a household
 * for one of its products.
 */
export const prices = pgTable(
  "prices",
  {
    id: idColumn(),
    origin: text().notNull(),
    tenantId: optionalTenantReference(),
    /** Provider id or `manual`. */
    source: text().notNull(),
    /** The source's name for it (`origin = 'provider'` only). */
    symbol: text(),
    /** The household's product (`origin = 'manual'` only). */
    instrumentId: uuid().references(() => instruments.id, { onDelete: "cascade" }),
    priceDate: businessDateColumn().notNull(),
    price: moneyAmountColumn().notNull(),
    currency: currencyColumn().notNull(),
    ...timestampColumns(),
  },
  (table) => [
    checkInValues("prices_origin_check", table.origin, ["provider", "manual"]),
    check(
      "prices_origin_tenant_check",
      sql`(${table.origin} = 'provider' and ${table.tenantId} is null and ${table.instrumentId} is null and ${table.symbol} is not null and ${table.source} <> 'manual') or (${table.origin} = 'manual' and ${table.tenantId} is not null and ${table.instrumentId} is not null and ${table.symbol} is null and ${table.source} = 'manual')`,
    ),
    check("prices_price_check", sql`${table.price} >= 0`),
    currencyCheck("prices_currency_check", table.currency),
    unique("prices_instrument_id_price_date_unique").on(table.instrumentId, table.priceDate),
    unique("prices_source_symbol_currency_price_date_unique").on(
      table.source,
      table.symbol,
      table.currency,
      table.priceDate,
    ),
    index("prices_tenant_id_idx").on(table.tenantId),
  ],
);

/** The append-only ledger (ADR-0016 rule 4): corrections are reversals, never edits. */
export const activities = pgTable(
  "activities",
  {
    id: idColumn(),
    tenantId: tenantReference(),
    accountId: uuid()
      .notNull()
      .references(() => accounts.id),
    positionId: uuid().references(() => positions.id),
    type: text().notNull(),
    activityDate: businessDateColumn().notNull(),
    /** Units bought or sold. For a split: new units for each old one. */
    quantity: moneyAmountColumn(),
    amount: moneyAmountColumn().notNull(),
    currency: currencyColumn().notNull(),
    feeAmount: moneyAmountColumn(),
    fxRateId: uuid().references(() => fxRates.id),
    expectedCashflowId: uuid().references(() => expectedCashflows.id),
    reversesActivityId: uuid().references((): AnyPgColumn => activities.id),
    idempotencyKey: text(),
    note: text(),
    createdBy: text().references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    checkInValues("activities_type_check", table.type, ACTIVITY_TYPES),
    currencyCheck("activities_currency_check", table.currency),
    check(
      "activities_quantity_check",
      sql`${table.type} not in ('buy', 'sell', 'split') or (${table.quantity} is not null and ${table.quantity} > 0)`,
    ),
    check("activities_split_amount_check", sql`${table.type} <> 'split' or ${table.amount} = 0`),
    check("activities_amount_check", sql`${table.amount} >= 0`),
    check("activities_fee_amount_check", sql`${table.feeAmount} is null or ${table.feeAmount} >= 0`),
    unique("activities_tenant_id_idempotency_key_unique").on(table.tenantId, table.idempotencyKey),
    unique("activities_reverses_activity_id_unique").on(table.reversesActivityId),
    index("activities_tenant_id_account_id_activity_date_idx").on(
      table.tenantId,
      table.accountId,
      table.activityDate,
    ),
    index("activities_position_id_idx").on(table.positionId),
  ],
);

/**
 * Something a household was told about (ADR-0027 §4): at most one open alert per cause. It's resolved when
 * the cause is gone; if it comes back, that's a new alert.
 */
export const alerts = pgTable(
  "alerts",
  {
    id: idColumn(),
    tenantId: tenantReference(),
    rule: text().notNull(),
    /** Identifies the cause, e.g. the rule plus an institution and a person. */
    dedupeKey: text().notNull(),
    institutionId: uuid().references(() => institutions.id, { onDelete: "cascade" }),
    householdMemberId: uuid().references(() => householdMembers.id, { onDelete: "cascade" }),
    positionId: uuid().references(() => positions.id, { onDelete: "cascade" }),
    /** The figures behind it (amount, share of net worth, status), kept current while it's open. */
    details: jsonb().notNull().default({}),
    openedOn: businessDateColumn().notNull(),
    resolvedOn: businessDateColumn(),
    readAt: timestamp({ withTimezone: true }),
    ...timestampColumns(),
  },
  (table) => [
    checkInValues("alerts_rule_check", table.rule, ALERT_RULES),
    checkDateRange("alerts_resolved_on_check", table.openedOn, table.resolvedOn),
    uniqueIndex("alerts_tenant_id_dedupe_key_open_unique")
      .on(table.tenantId, table.dedupeKey)
      .where(sql`${table.resolvedOn} is null`),
    index("alerts_tenant_id_resolved_on_idx").on(table.tenantId, table.resolvedOn),
  ],
);

/** A household's alert thresholds, as fractions of net worth. `null` switches the rule off. */
export const alertSettings = pgTable(
  "alert_settings",
  {
    tenantId: tenantReference().primaryKey(),
    concentrationThreshold: moneyAmountColumn().default(DEFAULT_ALERT_THRESHOLDS.concentration.toString()),
    subordinatedThreshold: moneyAmountColumn().default(DEFAULT_ALERT_THRESHOLDS.subordinated.toString()),
    /** Last business date the daily job checked this household. */
    evaluatedOn: businessDateColumn(),
    ...timestampColumns(),
  },
  (table) => [
    check(
      "alert_settings_concentration_threshold_check",
      sql`${table.concentrationThreshold} > 0 and ${table.concentrationThreshold} <= 1`,
    ),
    check(
      "alert_settings_subordinated_threshold_check",
      sql`${table.subordinatedThreshold} > 0 and ${table.subordinatedThreshold} <= 1`,
    ),
  ],
);
