// SPDX-License-Identifier: AGPL-3.0-only
import "server-only";

import {
  BUSINESS_DAY_CONVENTIONS,
  COMPOUNDING_METHODS,
  COUPON_FREQUENCIES,
  DAY_COUNT_CONVENTIONS,
  EARLY_REDEMPTION_RULE_TYPES,
} from "@tego/core";
import { getTranslations } from "next-intl/server";

import { LOCALES, type Locale } from "../../i18n/routing";
import { DEPOSIT_COLUMNS, type CsvVocabulary, type DepositColumn, type ValueGroup } from "./deposit-csv";
import { normalizeLabel } from "./normalize-label";

type LabelSet = {
  readonly header: (column: DepositColumn) => string;
  /** Every code of a group with its label. */
  readonly values: (group: ValueGroup) => (readonly [code: string, label: string])[];
};

/** Labels in one language; message keys are checked at compile time against the catalog. */
async function labelSetFor(locale: Locale): Promise<LabelSet> {
  const t = await getTranslations({ locale });
  return {
    header: (column) => t(`dataTransfer.columns.${column}`),
    values: (group) => {
      switch (group) {
        case "coupon_frequency":
          return COUPON_FREQUENCIES.map((code) => [code, t(`deposits.frequencies.${code}`)] as const);
        case "day_count":
          return DAY_COUNT_CONVENTIONS.map((code) => [code, t(`deposits.dayCounts.${code}`)] as const);
        case "business_day_convention":
          return BUSINESS_DAY_CONVENTIONS.map(
            (code) => [code, t(`deposits.businessDayConventions.${code}`)] as const,
          );
        case "compounding":
          return COMPOUNDING_METHODS.map((code) => [code, t(`deposits.compoundingMethods.${code}`)] as const);
        case "early_redemption":
          return EARLY_REDEMPTION_RULE_TYPES.map(
            (code) => [code, t(`deposits.earlyRedemptionRules.${code}`)] as const,
          );
        case "status":
          return (["open", "renewed"] as const).map(
            (code) => [code, t(`dataTransfer.depositStatus.${code}`)] as const,
          );
      }
    },
  };
}

function aliasesOf(sets: readonly LabelSet[], group: ValueGroup): ReadonlyMap<string, string> {
  const aliases = new Map<string, string>();
  for (const set of sets) {
    for (const [code, label] of set.values(group)) {
      aliases.set(normalizeLabel(code), code);
      aliases.set(normalizeLabel(label), code);
    }
  }
  return aliases;
}

/**
 * Headers and values in `locale` for export, and every spelling in every supported language (plus the
 * plain codes) for import, all from the message catalogs.
 */
export async function createCsvVocabulary(locale: Locale): Promise<CsvVocabulary> {
  const sets = await Promise.all(LOCALES.map((candidate) => labelSetFor(candidate)));
  const current = await labelSetFor(locale);

  const headerAliases = new Map<string, DepositColumn>();
  for (const column of DEPOSIT_COLUMNS) {
    headerAliases.set(normalizeLabel(column), column);
    for (const set of sets) headerAliases.set(normalizeLabel(set.header(column)), column);
  }

  return {
    header: current.header,
    value: (group, code) => new Map(current.values(group)).get(code) ?? code,
    headerAliases,
    valueAliases: {
      coupon_frequency: aliasesOf(sets, "coupon_frequency"),
      day_count: aliasesOf(sets, "day_count"),
      business_day_convention: aliasesOf(sets, "business_day_convention"),
      compounding: aliasesOf(sets, "compounding"),
      early_redemption: aliasesOf(sets, "early_redemption"),
      status: aliasesOf(sets, "status"),
    },
  };
}
