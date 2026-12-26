// SPDX-License-Identifier: AGPL-3.0-only
import "server-only";

import { ok, parseCurrencyCode, type InstrumentType, type IsoDate, type Result } from "@tego/core";
import { parseFixedRateTerms } from "@tego/db";
import { getTranslations } from "next-intl/server";

import { type Locale } from "../../i18n/routing";
import { type AppError } from "../../server/domain-error-mapping";
import { type TenantContext } from "../../server/tenant-context";
import { type AccountRepository } from "../accounts/account-repository";
import { type CashflowRepository } from "../fixed-income/cashflow-repository";
import { type CalendarLoader } from "../fixed-income/cashflow-service";
import { listDepositProductOptions } from "../fixed-income/deposit-product-options";
import { type DepositRepository } from "../fixed-income/deposit-repository";
import { type AddDepositInput } from "../fixed-income/deposit-schemas";
import { addDeposit, prepareDepositTerms } from "../fixed-income/deposit-service";
import { type InstitutionRepository } from "../institutions/institution-repository";
import { parseCsv } from "./csv";
import { createCsvVocabulary } from "./csv-vocabulary";
import { type DataTransferRepository } from "./data-transfer-repository";
import { normalizeLabel, readDepositRows, type DepositColumn, type RowError } from "./deposit-csv";
import { type ImportPreview, type PreviewRow } from "./import-types";

/** Imports are capped per file, so a mistaken upload can't create thousands of deposits at once. */
export const MAX_IMPORT_ROWS = 500;
export const MAX_IMPORT_CHARACTERS = 1_000_000;

type ImportDependencies = {
  readonly accounts: AccountRepository;
  readonly data: DataTransferRepository;
  readonly deposits: DepositRepository;
  readonly institutions: InstitutionRepository;
  readonly cashflows: CashflowRepository;
  readonly loadCalendar: CalendarLoader;
  readonly asOf: IsoDate;
};

/** Same account, name, start date, principal and currency: the same deposit. */
function duplicateKey(
  accountId: string,
  name: string,
  startDate: string,
  principal: string,
  currency: string,
) {
  return [accountId, normalizeLabel(name), startDate, principal, currency].join("|");
}

/**
 * Reads a deposits file and, when `commit` is set, creates every row that is ready (ADR-0025). Rows are
 * checked exactly as the form checks them; rows matching an existing deposit, or an earlier row of the same
 * file, are reported as duplicates and skipped, so importing the same file twice creates nothing new.
 */
export async function importDeposits(
  context: TenantContext,
  input: { readonly text: string; readonly locale: Locale; readonly commit: boolean },
  dependencies: ImportDependencies,
): Promise<Result<ImportPreview, AppError>> {
  if (input.text.length > MAX_IMPORT_CHARACTERS) return ok({ kind: "too_large", maxRows: MAX_IMPORT_ROWS });
  const parsed = parseCsv(input.text);
  if ("error" in parsed) return ok({ kind: "unreadable" });
  if (parsed.rows.length - 1 > MAX_IMPORT_ROWS) return ok({ kind: "too_large", maxRows: MAX_IMPORT_ROWS });

  const t = await getTranslations({ locale: input.locale });
  const vocabulary = await createCsvVocabulary(input.locale);
  const translateType = (type: InstrumentType) => t(`instrumentTypes.${type}`);
  const accounts = (await dependencies.accounts.listAccounts(context.tenantId)).map((account) => ({
    id: account.id,
    name: account.name,
    jurisdictionCode: account.institution?.jurisdictionCode ?? null,
  }));
  const read = readDepositRows(parsed.rows, {
    delimiter: parsed.delimiter,
    vocabulary,
    accounts,
    institutions: await dependencies.institutions.listVisible(context.tenantId),
    productsFor: (jurisdictionCode) =>
      listDepositProductOptions({ jurisdictionCode, language: input.locale, translateType }),
  });
  if ("missingColumns" in read) {
    return ok({
      kind: "missing_columns",
      columns: read.missingColumns.map((column) => vocabulary.header(column)),
    });
  }

  const seen = new Set<string>();
  for (const deposit of await dependencies.data.listDepositsForExport(context.tenantId)) {
    const currency = parseCurrencyCode(deposit.currency);
    const terms = currency.ok ? parseFixedRateTerms(deposit.terms, currency.value) : undefined;
    if (terms?.ok !== true) continue;
    const { principal, startDate } = terms.value.terms;
    seen.add(
      duplicateKey(
        deposit.accountId,
        deposit.name,
        startDate,
        principal.amount.toFixed(),
        principal.currency,
      ),
    );
  }

  const describe = (
    error: RowError | { readonly code: "invalid_terms" | "duplicate"; readonly column?: DepositColumn },
  ) =>
    t(`dataTransfer.rowErrors.${error.code}`, {
      column: error.column === undefined ? "" : vocabulary.header(error.column),
    });

  const rows: PreviewRow[] = [];
  let importedCount = 0;
  for (const row of read.rows) {
    const base = { line: row.line, name: row.name, accountName: row.accountName };
    const deposit: AddDepositInput | undefined = row.input;
    if (deposit === undefined) {
      rows.push({ ...base, status: "error", errors: row.errors.map(describe) });
      continue;
    }
    const jurisdictionCode =
      accounts.find(({ id }) => id === deposit.accountId)?.jurisdictionCode ?? undefined;
    const prepared = prepareDepositTerms(deposit, jurisdictionCode);
    if (!prepared.ok) {
      rows.push({ ...base, status: "error", errors: [describe({ code: "invalid_terms" })] });
      continue;
    }
    const key = duplicateKey(
      deposit.accountId,
      deposit.name,
      deposit.startDate,
      String(prepared.value.stored["principal"]),
      deposit.currency,
    );
    if (seen.has(key)) {
      rows.push({ ...base, status: "duplicate", errors: [describe({ code: "duplicate" })] });
      continue;
    }
    seen.add(key);
    if (!input.commit) {
      rows.push({ ...base, status: "ready", errors: [] });
      continue;
    }
    const added = await addDeposit(context, deposit, dependencies);
    if (!added.ok) {
      rows.push({ ...base, status: "error", errors: [describe({ code: "invalid_terms" })] });
      continue;
    }
    importedCount += 1;
    rows.push({ ...base, status: "imported", errors: [] });
  }
  return ok({ kind: "rows", rows, importedCount });
}
