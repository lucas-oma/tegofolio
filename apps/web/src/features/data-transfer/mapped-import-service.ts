// SPDX-License-Identifier: AGPL-3.0-only
import "server-only";

import {
  createMoney,
  Decimal,
  ok,
  parseIsoDate,
  type CurrencyCode,
  type Result,
  type UnitEntry,
} from "@tego/core";
import { getTranslations } from "next-intl/server";

import { formatDecimal } from "../../i18n/format-decimal";
import { formatIsoDate } from "../../i18n/format-iso-date";
import { formatMoney } from "../../i18n/format-money";
import { FORMAT_LOCALE_BY_LOCALE, type Locale } from "../../i18n/routing";
import { type AppError } from "../../server/domain-error-mapping";
import { type TenantContext } from "../../server/tenant-context";
import { type BalanceRepository } from "../balances/balance-repository";
import { type InvestmentRepository } from "../investments/investment-repository";
import {
  addInvestmentInputSchema,
  recordInvestmentEntryInputSchema,
  type AddInvestmentInput,
  type RecordInvestmentEntryInput,
} from "../investments/investment-schemas";
import {
  addInvestment,
  checkInvestmentEntry,
  prepareInvestment,
  recordInvestmentEntry,
} from "../investments/investment-service";
import { type RecordedEntry } from "../investments/unit-history";
import { type ResolutionRepository } from "../resolutions/resolution-repository";
import { FIELDS_BY_KIND, type ImportField, type ImportKind } from "./import-fields";
import { applyMapping, type ImportMapping, type MappedRow } from "./import-mapping";
import {
  importDepositTable,
  MAX_IMPORT_CHARACTERS,
  MAX_IMPORT_ROWS,
  type ImportDependencies,
} from "./import-service";
import { type ImportPreview, type PreviewRow } from "./import-types";
import { normalizeLabel } from "./normalize-label";
import { readTable } from "./read-table";

type MappedImportDependencies = ImportDependencies & {
  readonly investments: InvestmentRepository;
  readonly balances: BalanceRepository;
  readonly resolutions: ResolutionRepository;
};

type ImportRequest = {
  readonly mapping: ImportMapping;
  readonly locale: Locale;
  readonly commit: boolean;
};

/**
 * Reads the CSV of any bank or broker as the person said and, when `commit` is set, records the rows that
 * are ready (ADR-0039). Each row passes the same checks as the forms, and nothing repeated is recorded twice.
 */
export async function importMappedFile(
  context: TenantContext,
  input: ImportRequest & { readonly text: string; readonly kind: ImportKind },
  dependencies: MappedImportDependencies,
): Promise<Result<ImportPreview, AppError>> {
  if (input.text.length > MAX_IMPORT_CHARACTERS) return ok({ kind: "too_large", maxRows: MAX_IMPORT_ROWS });
  const table = readTable(input.text);
  if ("error" in table) return ok({ kind: "unreadable" });
  const mapped = applyMapping(input.kind, input.mapping, table.rows);
  if ("missingColumns" in mapped) return ok({ kind: "missing_columns", columns: mapped.missingColumns });
  if (mapped.rows.length > MAX_IMPORT_ROWS) return ok({ kind: "too_large", maxRows: MAX_IMPORT_ROWS });
  switch (input.kind) {
    case "deposits":
      return importMappedDeposits(context, mapped.rows, input, dependencies);
    case "investments":
      return ok(await importInvestments(context, mapped.rows, input, dependencies));
    case "investment_entries":
      return ok(await importInvestmentEntries(context, mapped.rows, input, dependencies));
  }
}

/** Something no field accepts, so the deposit reader reports the cell. */
const UNREADABLE_CELL = "?";

/** Deposits go through the reader of Tego's own file, as if it had been written with plain values. */
async function importMappedDeposits(
  context: TenantContext,
  rows: readonly MappedRow[],
  request: ImportRequest,
  dependencies: MappedImportDependencies,
): Promise<Result<ImportPreview, AppError>> {
  const fields = FIELDS_BY_KIND.deposits.map(({ field }) => field);
  const toText = (cell: MappedRow["cells"][ImportField]): string => {
    if (cell === undefined) return "";
    return "error" in cell || cell.isNegative === true ? UNREADABLE_CELL : cell.value;
  };
  const imported = await importDepositTable(
    context,
    {
      rows: [fields, ...rows.map(({ cells }) => fields.map((field) => toText(cells[field])))],
      delimiter: ",",
      locale: request.locale,
      commit: request.commit,
      hasAccountIds: true,
    },
    dependencies,
  );
  if (!imported.ok || imported.value.kind !== "rows") return imported;
  return ok({
    ...imported.value,
    rows: imported.value.rows.map((row, index) => ({ ...row, line: rows[index]?.line ?? row.line })),
  });
}

type CellError = {
  readonly code: "missing_value" | "invalid_amount" | "invalid_date" | "invalid_value" | "unexpected_sign";
  readonly field: ImportField;
};

/** Reads one row's cells, keeping what's wrong with them. */
function createCellReader({ cells }: MappedRow) {
  const errors: CellError[] = [];
  const read = (field: ImportField): string | undefined => {
    const cell = cells[field];
    if (cell === undefined) return undefined;
    if (!("error" in cell)) return cell.value;
    errors.push({ code: cell.error === "unknown_word" ? "invalid_value" : cell.error, field });
    return undefined;
  };
  return {
    errors,
    read,
    isNegative: (field: ImportField): boolean => {
      const cell = cells[field];
      return cell !== undefined && !("error" in cell) && cell.isNegative === true;
    },
    /** A cell that must have something. */
    require: (field: ImportField): string | undefined => {
      if (cells[field] === undefined) errors.push({ code: "missing_value", field });
      return read(field);
    },
    refuseNegative(...fields: readonly ImportField[]) {
      for (const field of fields) {
        if (this.isNegative(field)) errors.push({ code: "unexpected_sign", field });
      }
    },
  };
}

/** Units by the price of one, with the decimals the database keeps. */
const multiply = (quantity: string | undefined, unitAmount: string | undefined): string | undefined =>
  quantity === undefined || unitAmount === undefined
    ? undefined
    : new Decimal(quantity).times(unitAmount).toDecimalPlaces(10, Decimal.ROUND_HALF_EVEN).toFixed();

/** Leaves out what's missing, as the forms do. */
const omitUndefined = (fields: Readonly<Record<string, string | undefined>>): Record<string, string> =>
  Object.fromEntries(
    Object.entries(fields).flatMap(([key, value]) => (value === undefined ? [] : [[key, value] as const])),
  );

async function createWording(locale: Locale) {
  const t = await getTranslations({ locale });
  const formatLocale = FORMAT_LOCALE_BY_LOCALE[locale];
  return {
    t,
    cellError: ({ code, field }: CellError) =>
      t(`dataTransfer.rowErrors.${code}`, { column: t(`dataTransfer.columns.${field}`) }),
    day: (value: string) => {
      const date = parseIsoDate(value);
      return date.ok ? formatIsoDate(date.value, { locale: formatLocale, dateStyle: "medium" }) : value;
    },
    units: (quantity: string) => {
      const count = new Decimal(quantity);
      return t("investments.unitsHeld", {
        quantity: formatDecimal(count, { locale: formatLocale, maximumFractionDigits: 10 }),
        count: count.equals(1) ? 1 : 2,
      });
    },
    ratio: (value: string) =>
      t("investments.entries.split", {
        ratio: formatDecimal(new Decimal(value), { locale: formatLocale, maximumFractionDigits: 10 }),
      }),
    money: (amount: string, currency: CurrencyCode) =>
      formatMoney(createMoney(amount, currency), { locale: formatLocale }),
  };
}
type Wording = Awaited<ReturnType<typeof createWording>>;

const isSame = (a: string, b: string): boolean => normalizeLabel(a) === normalizeLabel(b);

/** The same product: by symbol when both have one, else by name. */
function isSameProduct(
  a: { readonly name: string; readonly symbol?: string | null | undefined },
  b: { readonly name: string; readonly symbol?: string | null | undefined },
): boolean {
  return a.symbol && b.symbol ? isSame(a.symbol, b.symbol) : isSame(a.name, b.name);
}

function describeInvestment(input: AddInvestmentInput, wording: Wording): string {
  return [
    wording.units(input.quantity),
    input.cost === undefined
      ? wording.t("investments.missingCost")
      : wording.t("dataTransfer.mapped.costOf", { amount: wording.money(input.cost, input.currency) }),
    wording.t("dataTransfer.mapped.sinceDay", { date: wording.day(input.date) }),
  ].join(" · ");
}

/** Shares, funds and coins held: each row is a new one, unless the account already has it. */
async function importInvestments(
  context: TenantContext,
  rows: readonly MappedRow[],
  { locale, commit }: ImportRequest,
  dependencies: MappedImportDependencies,
): Promise<ImportPreview> {
  const wording = await createWording(locale);
  const { t } = wording;
  const accounts = new Map(
    (await dependencies.accounts.listAccounts(context.tenantId)).map((account) => [account.id, account]),
  );
  const held = await dependencies.investments.listInvestments(context.tenantId);
  const inFile: AddInvestmentInput[] = [];

  const preview: PreviewRow[] = [];
  let importedCount = 0;
  for (const row of rows) {
    const cells = createCellReader(row);
    const accountId = cells.require("account");
    const [instrumentType, aliasKey] = (cells.require("product") ?? "").split(":");
    const quantity = cells.require("quantity");
    const name = cells.require("name");
    cells.refuseNegative("quantity", "cost", "unit_cost", "price");
    const fields = omitUndefined({
      accountId,
      instrumentType,
      aliasKey,
      name,
      symbol: cells.read("symbol"),
      currency: cells.require("currency"),
      date: cells.require("date"),
      quantity,
      cost: cells.read("cost") ?? multiply(quantity, cells.read("unit_cost")),
      price: cells.read("price"),
    });
    const base = {
      line: row.line,
      name: name ?? "",
      accountName: accounts.get(accountId ?? "")?.name ?? "",
    };
    const parsed = addInvestmentInputSchema.safeParse(fields);
    if (cells.errors.length > 0 || !parsed.success) {
      const errors =
        cells.errors.length > 0
          ? cells.errors.map(wording.cellError)
          : [t("dataTransfer.rowErrors.invalid_row")];
      preview.push({ ...base, status: "error", errors });
      continue;
    }
    const input = parsed.data;
    const described = { ...base, details: describeInvestment(input, wording) };
    const isRepeated = (other: { accountId: string; name: string; symbol?: string | null | undefined }) =>
      other.accountId === input.accountId && isSameProduct(other, input);
    if (held.some(isRepeated)) {
      preview.push({ ...described, status: "duplicate", errors: [t("dataTransfer.rowErrors.duplicate")] });
      continue;
    }
    if (inFile.some(isRepeated)) {
      preview.push({ ...described, status: "error", errors: [t("dataTransfer.rowErrors.repeated_in_file")] });
      continue;
    }
    const checked = commit
      ? await addInvestment(context, input, dependencies)
      : prepareInvestment(input, accounts.get(input.accountId), dependencies.asOf);
    if (!checked.ok) {
      preview.push({ ...described, status: "error", errors: [t(`errors.${checked.error.code}`)] });
      continue;
    }
    inFile.push(input);
    if (commit) importedCount += 1;
    preview.push({ ...described, status: commit ? "imported" : "ready", errors: [] });
  }
  return { kind: "rows", rows: preview, importedCount };
}

/** What makes two entries of an investment the same. Fees are left out: files and people often omit them. */
const toEntryKey = (type: string, date: string, quantity: Decimal | undefined, amount: Decimal | undefined) =>
  [type, date, quantity?.toFixed() ?? "", amount?.toFixed() ?? ""].join("|");

function toRecordedKey(entry: RecordedEntry): string {
  switch (entry.type) {
    case "buy":
    case "sell":
      return toEntryKey(entry.type, entry.date, entry.quantity, entry.amount.amount);
    case "split":
      return toEntryKey(entry.type, entry.date, entry.ratio, undefined);
    case "dividend":
    case "fee":
      return toEntryKey(entry.type, entry.date, undefined, entry.amount.amount);
  }
}

function toInputKey(input: RecordInvestmentEntryInput): string {
  switch (input.type) {
    case "buy":
    case "sell":
      return toEntryKey(input.type, input.date, new Decimal(input.quantity), new Decimal(input.amount));
    case "split":
      return toEntryKey(input.type, input.date, new Decimal(input.ratio), undefined);
    case "dividend":
    case "fee":
      return toEntryKey(input.type, input.date, undefined, new Decimal(input.amount));
  }
}

/** Within a day, in the order the core counts them, so a sale finds the units bought that day. */
const ORDER_WITHIN_DAY: Readonly<Record<RecordInvestmentEntryInput["type"], number>> = {
  split: 0,
  buy: 1,
  dividend: 2,
  fee: 2,
  sell: 3,
};

function readEntry(row: MappedRow, positionId: string) {
  const cells = createCellReader(row);
  const type = cells.require("type");
  const date = cells.require("date");
  const isTrade = type === "buy" || type === "sell";
  const quantity = isTrade ? cells.require("quantity") : undefined;
  const ratio = type === "split" ? cells.require("ratio") : undefined;
  const unitPrice = row.cells.amount === undefined ? cells.read("unit_price") : undefined;
  const amount =
    type === "split"
      ? undefined
      : isTrade && unitPrice !== undefined
        ? multiply(quantity, unitPrice)
        : cells.require("amount");
  // Files write purchases, charges and units sold with or without a minus. Elsewhere a minus means something
  // else, such as a dividend taken back.
  if (type === "sell" || type === "dividend") cells.refuseNegative("amount");
  if (type === "buy") cells.refuseNegative("quantity");
  cells.refuseNegative("unit_price", "ratio");
  const fee = isTrade ? cells.read("fee") : undefined;
  const parsed = recordInvestmentEntryInputSchema.safeParse(
    omitUndefined({ positionId, type, date, quantity, ratio, amount, fee }),
  );
  return { errors: cells.errors, input: parsed.success ? parsed.data : undefined };
}

function describeEntry(input: RecordInvestmentEntryInput, currency: CurrencyCode, wording: Wording): string {
  const { t } = wording;
  const parts = [t(`investments.entryTypes.${input.type}`), wording.day(input.date)];
  switch (input.type) {
    case "buy":
    case "sell":
      parts.push(wording.units(input.quantity), wording.money(input.amount, currency));
      if (input.fee !== undefined && !new Decimal(input.fee).isZero()) {
        parts.push(t("investments.withFee", { fee: wording.money(input.fee, currency) }));
      }
      break;
    case "split":
      parts.push(wording.ratio(input.ratio));
      break;
    case "dividend":
    case "fee":
      parts.push(wording.money(input.amount, currency));
      break;
  }
  return parts.join(" · ");
}

/** Purchases, sales and the rest, for investments already in Tego. Checked and recorded from the oldest. */
async function importInvestmentEntries(
  context: TenantContext,
  rows: readonly MappedRow[],
  { locale, commit }: ImportRequest,
  dependencies: MappedImportDependencies,
): Promise<ImportPreview> {
  const wording = await createWording(locale);
  const { t } = wording;
  const accountNames = new Map(
    (await dependencies.accounts.listAccounts(context.tenantId)).map(({ id, name }) => [id, name]),
  );
  const investments = await dependencies.investments.listInvestments(context.tenantId);

  const preview: PreviewRow[] = [];
  const pending: {
    readonly base: Omit<PreviewRow, "status" | "errors">;
    readonly investment: (typeof investments)[number];
    readonly input: RecordInvestmentEntryInput;
  }[] = [];
  let ignoredCount = 0;
  for (const row of rows) {
    const { type } = row.cells;
    if (type !== undefined && "value" in type && type.value === "ignore") {
      ignoredCount += 1;
      continue;
    }
    const cells = createCellReader(row);
    const accountId = cells.require("account");
    const symbol = cells.read("symbol");
    const name = cells.read("name");
    const inAccount = investments.filter((investment) => investment.accountId === accountId);
    const bySymbol = inAccount.filter(
      (investment) => symbol !== undefined && investment.symbol !== null && isSame(investment.symbol, symbol),
    );
    const matches =
      bySymbol.length > 0
        ? bySymbol
        : inAccount.filter((investment) => name !== undefined && isSame(investment.name, name));
    const [investment] = matches;
    const base = {
      line: row.line,
      name: investment?.name ?? name ?? symbol ?? "",
      accountName: accountNames.get(accountId ?? "") ?? "",
    };
    const entry = readEntry(row, investment?.positionId ?? "");
    const errors = [...cells.errors, ...entry.errors].map(wording.cellError);
    if (accountId !== undefined && !accountNames.has(accountId)) {
      errors.push(t("dataTransfer.rowErrors.unknown_account"));
    } else if (accountId !== undefined && investment === undefined) {
      errors.push(t("dataTransfer.rowErrors.unknown_investment"));
    } else if (matches.length > 1) {
      errors.push(t("dataTransfer.rowErrors.ambiguous_investment"));
    }
    const { currency } = row.cells;
    if (
      investment !== undefined &&
      currency !== undefined &&
      ("error" in currency || currency.value !== investment.history.currency)
    ) {
      errors.push(t("dataTransfer.rowErrors.other_currency", { currency: investment.history.currency }));
    }
    if (errors.length > 0 || investment === undefined || entry.input === undefined) {
      preview.push({
        ...base,
        status: "error",
        errors: errors.length > 0 ? errors : [t("dataTransfer.rowErrors.invalid_row")],
      });
      continue;
    }
    const details = describeEntry(entry.input, investment.history.currency, wording);
    pending.push({ base: { ...base, details }, investment, input: entry.input });
  }

  const recorded = new Map<string, number>();
  const toKey = (positionId: string, entryKey: string) => `${positionId}|${entryKey}`;
  for (const { positionId, history } of investments) {
    for (const entry of history.entries) {
      const key = toKey(positionId, toRecordedKey(entry));
      recorded.set(key, (recorded.get(key) ?? 0) + 1);
    }
  }
  pending.sort(
    ({ input: a }, { input: b }) =>
      a.date.localeCompare(b.date) || ORDER_WITHIN_DAY[a.type] - ORDER_WITHIN_DAY[b.type],
  );
  const added = new Map<string, UnitEntry[]>();
  let importedCount = 0;
  for (const { base, investment, input } of pending) {
    const { positionId, history } = investment;
    const key = toKey(positionId, toInputKey(input));
    const count = recorded.get(key) ?? 0;
    if (count > 0) {
      // Each one recorded accounts for one of the file: two equal purchases in a day can both be real.
      recorded.set(key, count - 1);
      preview.push({
        ...base,
        status: "duplicate",
        errors: [t("dataTransfer.rowErrors.duplicate_entry")],
      });
      continue;
    }
    const earlier = added.get(positionId) ?? [];
    const withEarlier = {
      ...history,
      entries: [...history.entries, ...earlier.map((entry) => ({ ...entry, activityId: "" }))],
    };
    const checked = checkInvestmentEntry(input, withEarlier, dependencies.asOf);
    const result = checked.ok && commit ? await recordInvestmentEntry(context, input, dependencies) : checked;
    if (!checked.ok || !result.ok) {
      const code = !checked.ok ? checked.error.code : result.ok ? "unexpected" : result.error.code;
      preview.push({ ...base, status: "error", errors: [t(`errors.${code}`)] });
      continue;
    }
    added.set(positionId, [...earlier, ...checked.value.unitEntries]);
    if (commit) importedCount += 1;
    preview.push({ ...base, status: commit ? "imported" : "ready", errors: [] });
  }
  return {
    kind: "rows",
    rows: preview.sort((a, b) => a.line - b.line),
    importedCount,
    ignoredCount,
  };
}
