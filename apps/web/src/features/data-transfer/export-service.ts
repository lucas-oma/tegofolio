// SPDX-License-Identifier: AGPL-3.0-only
import "server-only";

import {
  ACTIVITY_TYPES,
  Decimal,
  parseCurrencyCode,
  type InstrumentType,
  type IsoDate,
  type TenantId,
} from "@tego/core";
import { parseFixedRateTerms } from "@tego/db";
import { getTranslations } from "next-intl/server";

import { FORMAT_LOCALE_BY_LOCALE, type Locale } from "../../i18n/routing";
import { getProductLabel } from "../balances/product-labels";
import { type createCalendarRepository } from "../fixed-income/calendar-repository";
import { isPaymentPaused, type ResolutionRepository } from "../resolutions/resolution-repository";
import { serializeCsv, type CsvDelimiter } from "./csv";
import { createCsvVocabulary } from "./csv-vocabulary";
import { type DataTransferRepository } from "./data-transfer-repository";
import { buildDepositRows, type ExportedDeposit } from "./deposit-csv";
import { delimiterFor } from "./export-service-format";

/** Files a household can download. */
export const EXPORT_FILES = ["deposits", "payments", "activities"] as const;
export type ExportFile = (typeof EXPORT_FILES)[number];

export function isExportFile(value: string): value is ExportFile {
  return EXPORT_FILES.some((file) => file === value);
}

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
  },
): Promise<{ readonly fileName: string; readonly content: string }> {
  const t = await getTranslations({ locale: input.locale });
  const delimiter = delimiterFor(FORMAT_LOCALE_BY_LOCALE[input.locale]);
  const fileName = `${t(`dataTransfer.files.${file}.fileName`)}-${input.asOf}.csv`;
  const translateType = (type: InstrumentType) => t(`instrumentTypes.${type}`);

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
        ["date", "account", "deposit", "type", "amount", "currency", "id", "corrects", "note"] as const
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
        ];
      });
      return { fileName, content: serializeCsv([header, ...rows], { delimiter }) };
    }
  }
}
