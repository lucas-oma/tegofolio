// SPDX-License-Identifier: AGPL-3.0-only
import {
  BUSINESS_DAY_CONVENTIONS,
  COMPOUNDING_METHODS,
  COUPON_FREQUENCIES,
  DAY_COUNT_CONVENTIONS,
  EARLY_REDEMPTION_RULE_TYPES,
  type Decimal,
  type EarlyRedemptionRule,
  type FixedRateTerms,
} from "@tego/core";

import { parseLocalizedDecimal } from "../../i18n/parse-localized-decimal";
import { GENERIC_DEPOSIT_DEFAULTS, type DepositProductOption } from "../fixed-income/deposit-defaults";
import { addDepositInputSchema, type AddDepositInput } from "../fixed-income/deposit-schemas";
import { type CsvDelimiter } from "./csv";

/** Columns of the deposits file, in order. `institution` and `status` are informative and ignored on import. */
export const DEPOSIT_COLUMNS = [
  "account",
  "institution",
  "issuer",
  "product",
  "name",
  "currency",
  "principal",
  "annual_rate_percent",
  "start_date",
  "maturity_date",
  "coupon_frequency",
  "day_count",
  "business_day_convention",
  "compounding",
  "early_redemption",
  "penalty",
  "status",
] as const;
export type DepositColumn = (typeof DEPOSIT_COLUMNS)[number];

const REQUIRED_COLUMNS: readonly DepositColumn[] = [
  "account",
  "product",
  "name",
  "currency",
  "principal",
  "annual_rate_percent",
  "start_date",
  "maturity_date",
];

/** Enumerated values written as translated labels and read back from labels or codes. */
export const VALUE_GROUPS = {
  coupon_frequency: COUPON_FREQUENCIES,
  day_count: DAY_COUNT_CONVENTIONS,
  business_day_convention: BUSINESS_DAY_CONVENTIONS,
  compounding: COMPOUNDING_METHODS,
  early_redemption: EARLY_REDEMPTION_RULE_TYPES,
  status: ["open", "renewed"],
} as const;
export type ValueGroup = keyof typeof VALUE_GROUPS;

/** Translated headers and values for one language (export) plus every recognized spelling (import). */
export type CsvVocabulary = {
  readonly header: (column: DepositColumn) => string;
  readonly value: (group: ValueGroup, code: string) => string;
  /** Normalized header spellings (any language, or the column key) → column. */
  readonly headerAliases: ReadonlyMap<string, DepositColumn>;
  /** Per group, normalized value spellings (any language, or the code) → code. */
  readonly valueAliases: Readonly<Record<ValueGroup, ReadonlyMap<string, string>>>;
};

/** Case-, accent- and spacing-insensitive form used to match headers and values. */
export function normalizeLabel(value: string): string {
  return value.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim().toLowerCase();
}

/** A decimal in the file's style: `,` decimals without grouping for `;` files, `.` decimals for `,` files. */
function formatPlain(value: Decimal, delimiter: CsvDelimiter): string {
  const plain = value.toFixed();
  return delimiter === ";" ? plain.replace(".", ",") : plain;
}

/** A deposit as exported. */
export type ExportedDeposit = {
  readonly accountName: string;
  readonly institutionName: string | null;
  /** `null` when the account's institution owes it. */
  readonly issuerName: string | null;
  readonly productLabel: string;
  readonly name: string;
  readonly terms: FixedRateTerms;
  readonly isRenewed: boolean;
};

function penaltyOf(rule: EarlyRedemptionRule, delimiter: CsvDelimiter): string {
  switch (rule.type) {
    case "forfeit_interest_days":
      return String(rule.days);
    case "reduced_rate":
      return formatPlain(rule.rate.times(100), delimiter);
    case "forfeit_accrued_fraction":
      return formatPlain(rule.fraction.times(100), delimiter);
    case "not_allowed":
      return "";
  }
}

/** The deposits file: a header row, then one row per deposit (also the import template). */
export function buildDepositRows(
  deposits: readonly ExportedDeposit[],
  options: { readonly vocabulary: CsvVocabulary; readonly delimiter: CsvDelimiter },
): string[][] {
  const { vocabulary, delimiter } = options;
  const header = DEPOSIT_COLUMNS.map((column) => vocabulary.header(column));
  const rows = deposits.map(({ terms, ...deposit }) => {
    const cells: Record<DepositColumn, string> = {
      account: deposit.accountName,
      institution: deposit.institutionName ?? "",
      issuer: deposit.issuerName ?? "",
      product: deposit.productLabel,
      name: deposit.name,
      currency: terms.principal.currency,
      principal: formatPlain(terms.principal.amount, delimiter),
      annual_rate_percent: formatPlain(terms.rate.times(100), delimiter),
      start_date: terms.startDate,
      maturity_date: terms.maturityDate,
      coupon_frequency: vocabulary.value("coupon_frequency", terms.couponFrequency),
      day_count: vocabulary.value("day_count", terms.dayCount),
      business_day_convention: vocabulary.value("business_day_convention", terms.businessDayConvention),
      compounding: vocabulary.value("compounding", terms.compounding),
      early_redemption: vocabulary.value("early_redemption", terms.earlyRedemption.type),
      penalty: penaltyOf(terms.earlyRedemption, delimiter),
      status: vocabulary.value("status", deposit.isRenewed ? "renewed" : "open"),
    };
    return DEPOSIT_COLUMNS.map((column) => cells[column]);
  });
  return [header, ...rows];
}

/** Why a row can't be imported; `column` points at the cell. */
export type RowError = {
  readonly code:
    | "missing_value"
    | "invalid_amount"
    | "invalid_date"
    | "unknown_account"
    | "ambiguous_account"
    | "unknown_issuer"
    | "ambiguous_issuer"
    | "unknown_product"
    | "invalid_value";
  readonly column?: DepositColumn;
};

/** One data row, read: the deposit to create, or why it can't be. */
export type ReadDepositRow = {
  /** 1-based line in the file (the header is line 1). */
  readonly line: number;
  readonly name: string;
  readonly accountName: string;
  readonly input: AddDepositInput | undefined;
  readonly errors: readonly RowError[];
};

/** An account the rows can refer to by name. */
export type ImportAccount = {
  readonly id: string;
  readonly name: string;
  readonly jurisdictionCode: string | null;
};

/** `YYYY-MM-DD`, or `DD/MM/YYYY` (how spreadsheets in many locales rewrite dates when saving). */
function readDate(value: string): string | undefined {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(value);
  if (match === null) return undefined;
  const [, day = "", month = "", year = ""] = match;
  return `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
}

/**
 * Reads a deposits file (the export format, or a filled-in template). Headers and enumerated values may be
 * translated labels in any supported language or the plain codes. Optional technical columns default to
 * the product's usual terms (ADR-0021). Returns the required columns that are missing, if any.
 */
export function readDepositRows(
  rows: readonly (readonly string[])[],
  options: {
    readonly delimiter: CsvDelimiter;
    readonly vocabulary: CsvVocabulary;
    readonly accounts: readonly ImportAccount[];
    /** Institutions a row can name as its issuer. */
    readonly institutions: readonly { readonly id: string; readonly name: string }[];
    /** Fixed-rate products offered for an account's jurisdiction (pack products first, then generic types). */
    readonly productsFor: (jurisdictionCode: string | null) => readonly DepositProductOption[];
  },
): { readonly missingColumns: readonly DepositColumn[] } | { readonly rows: readonly ReadDepositRow[] } {
  const [header = [], ...data] = rows;
  const columnIndex = new Map<DepositColumn, number>();
  header.forEach((label, index) => {
    const column = options.vocabulary.headerAliases.get(normalizeLabel(label));
    if (column !== undefined && !columnIndex.has(column)) columnIndex.set(column, index);
  });
  const missingColumns = REQUIRED_COLUMNS.filter((column) => !columnIndex.has(column));
  if (missingColumns.length > 0) return { missingColumns };

  const decimalLocale = options.delimiter === ";" ? "es-PY" : "en-US";
  return {
    rows: data.map((cells, index): ReadDepositRow => {
      const errors: RowError[] = [];
      const cell = (column: DepositColumn) => {
        const position = columnIndex.get(column);
        return position === undefined ? "" : (cells[position] ?? "").trim();
      };
      const required = (column: DepositColumn) => {
        const value = cell(column);
        if (value === "") errors.push({ code: "missing_value", column });
        return value;
      };
      const decimal = (column: DepositColumn, value: string) => {
        if (value === "") return undefined;
        const parsed = parseLocalizedDecimal(value, decimalLocale);
        if (parsed === undefined) errors.push({ code: "invalid_amount", column });
        return parsed;
      };
      const date = (column: DepositColumn, value: string) => {
        if (value === "") return undefined;
        const parsed = readDate(value);
        if (parsed === undefined) errors.push({ code: "invalid_date", column });
        return parsed;
      };
      const enumerated = (group: Exclude<ValueGroup, "status">, fallback: string) => {
        const value = cell(group);
        if (value === "") return fallback;
        const code = options.vocabulary.valueAliases[group].get(normalizeLabel(value));
        if (code === undefined) errors.push({ code: "invalid_value", column: group });
        return code ?? fallback;
      };

      const accountName = required("account");
      const name = required("name");
      const matches = options.accounts.filter(
        (account) => normalizeLabel(account.name) === normalizeLabel(accountName),
      );
      if (accountName !== "" && matches.length === 0)
        errors.push({ code: "unknown_account", column: "account" });
      if (matches.length > 1) errors.push({ code: "ambiguous_account", column: "account" });
      const account = matches.length === 1 ? matches[0] : undefined;

      const issuerCell = normalizeLabel(cell("issuer"));
      const issuers =
        issuerCell === ""
          ? []
          : options.institutions.filter((institution) => normalizeLabel(institution.name) === issuerCell);
      if (issuerCell !== "" && issuers.length === 0)
        errors.push({ code: "unknown_issuer", column: "issuer" });
      if (issuers.length > 1) errors.push({ code: "ambiguous_issuer", column: "issuer" });

      const productCell = normalizeLabel(required("product"));
      const products = options.productsFor(account?.jurisdictionCode ?? null);
      const product = products.find(
        (option) =>
          normalizeLabel(option.label) === productCell ||
          option.value === productCell ||
          option.value.split(":")[1] === productCell,
      );
      if (productCell !== "" && product === undefined)
        errors.push({ code: "unknown_product", column: "product" });
      const defaults = product?.defaults ?? GENERIC_DEPOSIT_DEFAULTS;

      const principal = decimal("principal", required("principal"));
      const rate = decimal("annual_rate_percent", required("annual_rate_percent"));
      const startDate = date("start_date", required("start_date"));
      const maturityDate = date("maturity_date", required("maturity_date"));
      const earlyRedemptionType = enumerated("early_redemption", defaults.earlyRedemptionType);
      const penaltyCell = cell("penalty");
      const penalty =
        earlyRedemptionType === "forfeit_interest_days" ? penaltyCell : decimal("penalty", penaltyCell);
      const fallbackPenalty =
        earlyRedemptionType === "forfeit_interest_days"
          ? defaults.penaltyDays
          : earlyRedemptionType === "reduced_rate"
            ? defaults.penaltyRatePercent
            : defaults.penaltyFractionPercent;

      const [instrumentType, aliasKey] = (product?.value ?? "").split(":");
      const parsed = addDepositInputSchema.safeParse({
        accountId: account?.id,
        instrumentType,
        aliasKey,
        name,
        issuerInstitutionId: issuers[0]?.id,
        currency: required("currency").toUpperCase(),
        principalAmount: principal,
        annualRatePercent: rate,
        startDate,
        maturityDate,
        couponFrequency: enumerated("coupon_frequency", defaults.couponFrequency),
        dayCount: enumerated("day_count", defaults.dayCount),
        compounding: enumerated("compounding", defaults.compounding),
        businessDayConvention: enumerated("business_day_convention", defaults.businessDayConvention),
        earlyRedemption: {
          type: earlyRedemptionType,
          days:
            earlyRedemptionType === "forfeit_interest_days"
              ? penalty !== undefined && penalty !== ""
                ? penalty
                : fallbackPenalty
              : undefined,
          ratePercent: earlyRedemptionType === "reduced_rate" ? (penalty ?? fallbackPenalty) : undefined,
          fractionPercent:
            earlyRedemptionType === "forfeit_accrued_fraction" ? (penalty ?? fallbackPenalty) : undefined,
        },
      });
      if (errors.length === 0 && !parsed.success) {
        const column = parsed.error.issues[0]?.path[0];
        errors.push({
          code: "invalid_value",
          ...(column === "currency"
            ? { column: "currency" }
            : column === "earlyRedemption"
              ? { column: "penalty" }
              : {}),
        });
      }
      return {
        line: index + 2,
        name,
        accountName,
        input: errors.length === 0 && parsed.success ? parsed.data : undefined,
        errors,
      };
    }),
  };
}
