// SPDX-License-Identifier: AGPL-3.0-only
import { isInstrumentType, type InstrumentType } from "@tego/core";
import { getInstrumentAliasLabel, listInstrumentAliases } from "@tego/jurisdictions-loader/catalog";

import { type ProductOption } from "./components/add-balance-form";

/** Generic products offered for balances-only tracking. */
const GENERIC_BALANCE_PRODUCTS: readonly InstrumentType[] = [
  "time_deposit",
  "savings_account",
  "checking_account",
  "cooperative_deposit",
  "cash",
  "investment_fund",
  "bank_senior_bond",
  "bank_subordinated_bond",
  "corporate_bond",
  "government_bond",
];

type TranslateInstrumentType = (type: InstrumentType) => string;

/**
 * Products to offer for an account: the local names from the institution's jurisdiction pack first
 * (e.g. a country's term-deposit name), then the generic types. No jurisdiction is named in code.
 */
export function listProductOptions(options: {
  readonly jurisdictionCode: string | null;
  readonly language: string;
  readonly translateType: TranslateInstrumentType;
  /** Which types to offer; by default, those with a balance. */
  readonly types?: readonly InstrumentType[];
}): ProductOption[] {
  const types = options.types ?? GENERIC_BALANCE_PRODUCTS;
  const local: ProductOption[] =
    options.jurisdictionCode === null
      ? []
      : listInstrumentAliases(options.jurisdictionCode)
          .filter(({ instrumentType }) => types.includes(instrumentType))
          .map(({ id, instrumentType }) => ({
            value: `${instrumentType}:${id}`,
            label:
              getInstrumentAliasLabel({
                jurisdictionCode: options.jurisdictionCode ?? "",
                aliasKey: id,
                language: options.language,
              }) ?? options.translateType(instrumentType),
            group: "local",
          }));
  const generic: ProductOption[] = types.map((type) => ({
    value: type,
    label: options.translateType(type),
    group: "generic",
  }));
  return [...local, ...generic];
}

/** The label of a held product: its local name when it has one, otherwise the generic type name. */
export function getProductLabel(options: {
  readonly instrumentType: string;
  readonly aliasKey: string | null;
  readonly aliasJurisdictionCode: string | null;
  readonly language: string;
  readonly translateType: TranslateInstrumentType;
}): string {
  if (options.aliasKey !== null && options.aliasJurisdictionCode !== null) {
    const local = getInstrumentAliasLabel({
      jurisdictionCode: options.aliasJurisdictionCode,
      aliasKey: options.aliasKey,
      language: options.language,
    });
    if (local !== undefined) return local;
  }
  return isInstrumentType(options.instrumentType)
    ? options.translateType(options.instrumentType)
    : options.instrumentType;
}
