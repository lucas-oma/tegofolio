// SPDX-License-Identifier: AGPL-3.0-only
import {
  createMoney,
  Decimal,
  getMinorUnits,
  getSchemeVersionAt,
  INSTITUTION_TYPES,
  parseCurrencyCode,
  type InstrumentType,
  type IsoDate,
  type Money,
} from "@tego/core";
import { listInstrumentAliases } from "@tego/jurisdictions-loader/catalog";
import { type InsuranceRules } from "@tego/jurisdictions-schema";

import { parseLocalizedDecimal } from "../../i18n/parse-localized-decimal";
import { type CalculatorLine } from "./calculate-coverage";
import { type CalculatorInstitution } from "./calculator-data";

/** The value of the institution field for one that isn't on the list. */
export const OTHER_INSTITUTION = "other";
export const MAX_OWNERS = 10;
const MAX_INTEGER_DIGITS = 15;

/** One product's fields exactly as typed. */
export type ProductDraft = {
  readonly draftId: string;
  readonly institutionId: string;
  readonly otherName: string;
  readonly otherType: string;
  /** Local product name (pack alias). */
  readonly productId: string;
  readonly amount: string;
  readonly currency: string;
  readonly ownerCount: string;
  readonly debt: string;
  readonly ownershipCategory: string;
};

export type DraftContext = {
  readonly jurisdictionCode: string;
  readonly institutions: readonly CalculatorInstitution[];
  /** BCP 47 locale the amounts are typed in. */
  readonly formatLocale: string;
};

/** An amount as typed: `undefined` when empty, `"invalid"` when it isn't one in that currency. */
export function parseAmount(
  text: string,
  currency: string,
  formatLocale: string,
): Money | "invalid" | undefined {
  if (text.trim() === "") return undefined;
  const code = parseCurrencyCode(currency);
  const plain = parseLocalizedDecimal(text, formatLocale);
  if (!code.ok || plain === undefined) return "invalid";
  if ((plain.split(".")[0] ?? "").length > MAX_INTEGER_DIGITS) return "invalid";
  if (new Decimal(plain).decimalPlaces() > getMinorUnits(code.value)) return "invalid";
  return createMoney(plain, code.value);
}

/**
 * The institution of a draft. One that isn't on the list is recognised by its name and type, so the same
 * name on two products counts as one institution.
 */
export function findDraftInstitution(
  draft: ProductDraft,
  context: Pick<DraftContext, "institutions" | "jurisdictionCode">,
): CalculatorLine["institution"] | undefined {
  if (draft.institutionId !== OTHER_INSTITUTION) {
    const found = context.institutions.find(({ institutionId }) => institutionId === draft.institutionId);
    return found === undefined ? undefined : { ...found, groupKey: found.groupKey ?? undefined };
  }
  const name = draft.otherName.trim().replace(/\s+/g, " ");
  const type = INSTITUTION_TYPES.find((candidate) => candidate === draft.otherType);
  if (name === "" || type === undefined) return undefined;
  return {
    institutionId: `${OTHER_INSTITUTION}/${type}/${name.toLowerCase()}`,
    name,
    type,
    jurisdiction: context.jurisdictionCode,
  };
}

/** A draft ready to calculate, or `undefined` while something is missing or invalid. */
export function toCalculatorLine(draft: ProductDraft, context: DraftContext): CalculatorLine | undefined {
  const institution = findDraftInstitution(draft, context);
  const product = listInstrumentAliases(context.jurisdictionCode).find(({ id }) => id === draft.productId);
  const amount = parseAmount(draft.amount, draft.currency, context.formatLocale);
  const debt = parseAmount(draft.debt, draft.currency, context.formatLocale);
  const ownerCount = Number(draft.ownerCount);
  if (institution === undefined || product === undefined) return undefined;
  if (amount === undefined || amount === "invalid" || debt === "invalid") return undefined;
  if (!Number.isInteger(ownerCount) || ownerCount < 1 || ownerCount > MAX_OWNERS) return undefined;
  return {
    lineId: draft.draftId,
    institution,
    instrumentType: product.instrumentType,
    amount,
    ownerCount,
    debt,
    ownershipCategory: draft.ownershipCategory === "" ? undefined : draft.ownershipCategory,
  };
}

/** The local products a country's insurance rules say something about, covered or not. */
export function listCalculatorProducts(
  jurisdictionCode: string,
  rules: InsuranceRules,
  asOf: IsoDate,
): readonly { readonly id: string; readonly instrumentType: InstrumentType }[] {
  const mentioned = new Set(
    rules.schemes
      .filter(({ scheme }) => scheme.jurisdiction === jurisdictionCode)
      .flatMap(({ scheme }) => {
        const version = getSchemeVersionAt(scheme, asOf);
        return version === undefined
          ? []
          : [...version.coveredInstrumentTypes, ...version.excludedInstrumentTypes];
      }),
  );
  return listInstrumentAliases(jurisdictionCode).filter(({ instrumentType }) =>
    mentioned.has(instrumentType),
  );
}
