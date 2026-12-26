// SPDX-License-Identifier: AGPL-3.0-only
import "server-only";

import {
  ACCOUNT_KINDS,
  ACTIVITY_TYPES,
  Decimal,
  parseCurrencyCode,
  type InstrumentType,
  type IsoDate,
  type TenantId,
} from "@tego/core";
import { parseFixedRateTerms } from "@tego/db";
import { getOwnershipCategoryLabel } from "@tego/jurisdictions-loader/catalog";
import { getTranslations } from "next-intl/server";
import { z } from "zod";

import { FORMAT_LOCALE_BY_LOCALE, type Locale } from "../../i18n/routing";
import { type AccountRepository } from "../accounts/account-repository";
import { type OwnerRepository } from "../accounts/owner-repository";
import { getProductLabel } from "../balances/product-labels";
import { type createCalendarRepository } from "../fixed-income/calendar-repository";
import { type CoverageRepository } from "../insurance-coverage/coverage-repository";
import { type OwnCoverageRepository } from "../own-coverage/own-coverage-repository";
import { OWN_COVERAGE_SCOPES } from "../own-coverage/own-coverage-schemas";
import { isPaymentPaused, type ResolutionRepository } from "../resolutions/resolution-repository";
import { serializeCsv, type CsvDelimiter } from "./csv";
import { createCsvVocabulary } from "./csv-vocabulary";
import { type DataTransferRepository } from "./data-transfer-repository";
import { buildDepositRows, type ExportedDeposit } from "./deposit-csv";
import { delimiterFor } from "./export-service-format";

/** Files a household can download. */
export const EXPORT_FILES = [
  "deposits",
  "balances",
  "payments",
  "activities",
  "accounts",
  "own_coverage",
] as const;
export type ExportFile = (typeof EXPORT_FILES)[number];

export function isExportFile(value: string): value is ExportFile {
  return EXPORT_FILES.some((file) => file === value);
}

/** The rate a balance can keep, as a fraction. */
const balanceTermsSchema = z.object({
  nominalAnnualRate: z
    .string()
    .regex(/^\d+(\.\d+)?$/)
    .optional(),
});

const plain = (value: string, delimiter: CsvDelimiter) => {
  const text = new Decimal(value).toFixed();
  return delimiter === ";" ? text.replace(".", ",") : text;
};

/**
 * One of the household's CSV files (ADR-0025), with translated headers and values, in the spreadsheet
 * convention of the user's language. Returns the file name (without date) and content.
 */
export async function buildExport(
  file: ExportFile,
  input: { readonly tenantId: TenantId; readonly locale: Locale; readonly asOf: IsoDate },
  dependencies: {
    readonly data: DataTransferRepository;
    readonly calendar: ReturnType<typeof createCalendarRepository>;
    readonly resolutions: ResolutionRepository;
    readonly accounts: AccountRepository;
    readonly owners: OwnerRepository;
    readonly coverage: CoverageRepository;
    readonly ownCoverages: OwnCoverageRepository;
  },
): Promise<{ readonly fileName: string; readonly content: string }> {
  const t = await getTranslations({ locale: input.locale });
  const delimiter = delimiterFor(FORMAT_LOCALE_BY_LOCALE[input.locale]);
  const fileName = `${t(`dataTransfer.files.${file}.fileName`)}-${input.asOf}.csv`;
  const translateType = (type: InstrumentType) => t(`instrumentTypes.${type}`);

  const optional = (value: string | null | undefined) =>
    value === null || value === undefined ? "" : plain(value, delimiter);
  const yesOrNo = (value: boolean) => t(value ? "dataTransfer.yes" : "dataTransfer.no");

  switch (file) {
    case "deposits": {
      const deposits: ExportedDeposit[] = [];
      for (const row of await dependencies.data.listDepositsForExport(input.tenantId)) {
        const currency = parseCurrencyCode(row.currency);
        if (!currency.ok) continue;
        const parsed = parseFixedRateTerms(row.terms, currency.value);
        if (!parsed.ok) continue;
        deposits.push({
          accountName: row.accountName,
          institutionName: row.institutionName,
          issuerName: row.issuerName,
          productLabel: getProductLabel({ ...row, language: input.locale, translateType }),
          name: row.name,
          terms: parsed.value.terms,
          isRenewed: row.isRenewed,
        });
      }
      const vocabulary = await createCsvVocabulary(input.locale);
      return {
        fileName,
        content: serializeCsv(buildDepositRows(deposits, { vocabulary, delimiter }), { delimiter }),
      };
    }
    case "payments": {
      const payments = await dependencies.calendar.listPayments(input.tenantId);
      const stopped = await dependencies.resolutions.listStoppedPositions(input.tenantId, input.asOf);
      const rows = [
        (["deposit", "kind", "due_date", "amount", "currency", "status"] as const).map((column) =>
          t(`dataTransfer.columns.${column}`),
        ),
        ...payments.map((payment) => [
          payment.depositName,
          t(`deposits.kinds.${payment.kind}`),
          payment.dueDate,
          plain(payment.amount.amount.toFixed(), delimiter),
          payment.amount.currency,
          payment.status !== "paid" && isPaymentPaused(stopped, payment)
            ? t("resolutions.paused")
            : t(`deposits.statuses.${payment.status}`),
        ]),
      ];
      return { fileName, content: serializeCsv(rows, { delimiter }) };
    }
    case "activities": {
      const activities = await dependencies.data.listActivitiesForExport(input.tenantId);
      const header = (
        [
          "date",
          "account",
          "deposit",
          "type",
          "amount",
          "currency",
          "id",
          "corrects",
          "note",
          "quantity",
          "fee",
        ] as const
      ).map((column) => t(`dataTransfer.columns.${column}`));
      const rows = activities.map((activity) => {
        const type = ACTIVITY_TYPES.find((candidate) => candidate === activity.type);
        return [
          activity.date,
          activity.accountName,
          activity.depositName ?? "",
          type === undefined ? activity.type : t(`dataTransfer.activityTypes.${type}`),
          plain(activity.amount, delimiter),
          activity.currency,
          activity.id,
          activity.reversesActivityId ?? "",
          activity.note ?? "",
          optional(activity.quantity),
          optional(activity.feeAmount),
        ];
      });
      return { fileName, content: serializeCsv([header, ...rows], { delimiter }) };
    }
    case "balances": {
      const header = (
        [
          "account",
          "institution",
          "issuer",
          "product",
          "name",
          "currency",
          "balance_date",
          "principal",
          "accrued_interest",
          "overdue",
          "annual_rate_percent",
          "maturity_date",
          "status",
          "quantity",
        ] as const
      ).map((column) => t(`dataTransfer.columns.${column}`));
      const rows = (await dependencies.data.listBalancesForExport(input.tenantId)).map((row) => {
        const terms = balanceTermsSchema.safeParse(row.terms);
        const rate = terms.success ? terms.data.nominalAnnualRate : undefined;
        return [
          row.accountName,
          row.institutionName ?? "",
          row.issuerName ?? "",
          getProductLabel({ ...row, language: input.locale, translateType }),
          row.name,
          row.currency,
          row.asOfDate,
          optional(row.principalAmount),
          optional(row.accruedInterestAmount),
          optional(row.overdueAmount),
          rate === undefined ? "" : plain(new Decimal(rate).times(100).toFixed(), delimiter),
          row.maturityDate ?? "",
          t(row.closedOn === null ? "dataTransfer.depositStatus.open" : "dataTransfer.closed"),
          optional(row.quantity),
        ];
      });
      return { fileName, content: serializeCsv([header, ...rows], { delimiter }) };
    }
    case "accounts": {
      const header = (
        ["account", "institution", "account_kind", "ownership_category", "owner", "in_household"] as const
      ).map((column) => t(`dataTransfer.columns.${column}`));
      const owners = await dependencies.owners.listAccountOwners(input.tenantId);
      const categories = new Map(
        (await dependencies.coverage.listAccounts(input.tenantId)).map(
          ({ accountId, ownershipCategory }) => [accountId, ownershipCategory] as const,
        ),
      );
      const rows = (await dependencies.accounts.listAccounts(input.tenantId)).flatMap((account) => {
        const kind = ACCOUNT_KINDS.find((candidate) => candidate === account.kind);
        const categoryId = categories.get(account.id) ?? undefined;
        const category =
          categoryId === undefined
            ? ""
            : (getOwnershipCategoryLabel({
                jurisdictionCode: account.institution?.jurisdictionCode ?? "",
                categoryId,
                language: input.locale,
              }) ?? categoryId);
        return owners
          .filter(({ accountId }) => accountId === account.id)
          .map((owner) => [
            account.name,
            account.institution?.name ?? "",
            kind === undefined ? account.kind : t(`accountKinds.${kind}`),
            category,
            owner.name,
            yesOrNo(owner.householdMemberId !== null),
          ]);
      });
      return { fileName, content: serializeCsv([header, ...rows], { delimiter }) };
    }
    case "own_coverage": {
      const header = (
        [
          "name",
          "guarantor",
          "currency",
          "limit",
          "covered_percent",
          "limit_scope",
          "covers_interest",
          "products",
          "places",
          "first_day",
          "last_day",
          "note",
        ] as const
      ).map((column) => t(`dataTransfer.columns.${column}`));
      const institutionNames = new Map(
        (await dependencies.coverage.listInstitutions(input.tenantId)).map(
          ({ institutionId, name }) => [institutionId, name] as const,
        ),
      );
      const accountNames = new Map(
        (await dependencies.accounts.listAccounts(input.tenantId)).map(({ id, name }) => [id, name] as const),
      );
      const rows = (await dependencies.ownCoverages.listOwnCoverages(input.tenantId)).map((entry) => {
        const { version } = entry;
        const scope = OWN_COVERAGE_SCOPES.find((candidate) => candidate === version.scope);
        const ratio = version.coinsurance?.ratio ?? new Decimal(1);
        return [
          entry.name,
          entry.guarantorName ?? institutionNames.get(entry.guarantorInstitutionId ?? "") ?? "",
          entry.currency,
          version.cap.type === "fixed" ? plain(version.cap.amount.amount.toFixed(), delimiter) : "",
          plain(ratio.times(100).toFixed(), delimiter),
          scope === undefined ? version.scope : t(`ownCoverage.scopes.${scope}`),
          yesOrNo(version.coveredBase !== "principal_only"),
          version.coveredInstrumentTypes.map(translateType).join(", "),
          [
            ...entry.institutionIds.flatMap((id) => institutionNames.get(id) ?? []),
            ...entry.accountIds.flatMap((id) => accountNames.get(id) ?? []),
          ].join(", "),
          entry.effectiveFrom,
          entry.effectiveTo ?? "",
          entry.note ?? "",
        ];
      });
      return { fileName, content: serializeCsv([header, ...rows], { delimiter }) };
    }
  }
}
