// SPDX-License-Identifier: AGPL-3.0-only
"use client";

import {
  Decimal,
  getSchemeVersionAt,
  parseIsoDate,
  type ExchangeRate,
  type InsuranceScheme,
  type IsoDate,
} from "@tego/core";
import {
  findPackCatalogEntry,
  getInstrumentAliasLabel,
  getOwnershipCategoryLabel,
  getProviderLabel,
} from "@tego/jurisdictions-loader/catalog";
import { type InsuranceRules } from "@tego/jurisdictions-schema";
import { Button, Card } from "@tego/ui";
import { useLocale, useTranslations } from "next-intl";
import { useMemo, useState } from "react";

import { formatDecimal } from "../../../i18n/format-decimal";
import { formatIsoDate } from "../../../i18n/format-iso-date";
import { FORMAT_LOCALE_BY_LOCALE } from "../../../i18n/routing";
import { CoverageSources } from "../../insurance-coverage/components/coverage-sources";
import { findCapParameter, listOwnershipCategoryIds } from "../../insurance-coverage/evaluate-scheme-group";
import { calculateCoverage } from "../calculate-coverage";
import { type CalculatorInstitution, type CalculatorRate } from "../calculator-data";
import {
  findDraftInstitution,
  listCalculatorProducts,
  OTHER_INSTITUTION,
  toCalculatorLine,
  type ProductDraft,
} from "../product-draft";
import { CalculatorResults } from "./calculator-results";
import { ProductFields } from "./product-fields";

const MAX_PRODUCTS = 50;

type CountryCalculatorProps = {
  readonly jurisdictionCode: string;
  readonly rules: InsuranceRules;
  readonly institutions: readonly CalculatorInstitution[];
  readonly rates: ReadonlyMap<ExchangeRate, CalculatorRate>;
  readonly asOf: IsoDate;
};

/** The products a visitor enters for one country and their coverage, worked out as they type. */
export function CountryCalculator(props: CountryCalculatorProps) {
  const { jurisdictionCode, rules, institutions, rates, asOf } = props;
  const locale = useLocale();
  const t = useTranslations("calculator");
  const tCoverage = useTranslations("coverage");
  const formatLocale = FORMAT_LOCALE_BY_LOCALE[locale];
  const pack = findPackCatalogEntry(jurisdictionCode);
  const currencies = [...new Set([pack?.currency ?? "", ...(pack?.officialFx?.baseCurrencies ?? [])])];
  const createDraft = (id: number): ProductDraft => ({
    draftId: `product-${String(id)}`,
    institutionId: institutions.length === 0 ? OTHER_INSTITUTION : "",
    otherName: "",
    otherType: "bank",
    productId: "",
    amount: "",
    currency: currencies[0] ?? "",
    ownerCount: "1",
    debt: "",
    ownershipCategory: "",
  });
  const [nextId, setNextId] = useState(2);
  const [drafts, setDrafts] = useState<readonly ProductDraft[]>(() => [createDraft(1)]);

  const products = listCalculatorProducts(jurisdictionCode, rules, asOf).map(({ id }) => ({
    value: id,
    label: getInstrumentAliasLabel({ jurisdictionCode, aliasKey: id, language: locale }) ?? id,
  }));
  const coverage = useMemo(() => {
    const context = { jurisdictionCode, institutions, formatLocale };
    const lines = drafts.flatMap((draft) => toCalculatorLine(draft, context) ?? []);
    return lines.length === 0
      ? undefined
      : calculateCoverage({ lines, rules, rates: [...rates.keys()], asOf });
  }, [drafts, jurisdictionCode, institutions, formatLocale, rules, rates, asOf]);

  const listCategories = (draft: ProductDraft) => {
    const institution = findDraftInstitution(draft, { jurisdictionCode, institutions });
    const ids =
      institution === undefined ? [] : listOwnershipCategoryIds({ rules, institutions: [institution], asOf });
    return ids.map((id) => ({
      value: id,
      label: getOwnershipCategoryLabel({ jurisdictionCode, categoryId: id, language: locale }) ?? id,
    }));
  };
  const getProductName = (draftId: string): string | undefined => {
    const draft = drafts.find((candidate) => candidate.draftId === draftId);
    return products.find(({ value }) => value === draft?.productId)?.label;
  };
  const toRulesInForce = (scheme: InsuranceScheme) => {
    const version = getSchemeVersionAt(scheme, asOf);
    if (version === undefined) return [];
    return [{ scheme, version, capParameter: findCapParameter(version, rules.parameterSeries, asOf) }];
  };

  return (
    <div className="flex flex-col gap-8">
      <section aria-label={t("products")} className="flex flex-col gap-3">
        {drafts.map((draft, index) => {
          const categories = listCategories(draft);
          return (
            <ProductFields
              key={draft.draftId}
              number={index + 1}
              jurisdictionCode={jurisdictionCode}
              draft={draft}
              institutions={institutions}
              products={products}
              currencies={currencies}
              ownershipCategories={categories}
              formatLocale={formatLocale}
              onChange={(change) => {
                setDrafts((current) =>
                  current.map((entry) => (entry.draftId === draft.draftId ? { ...entry, ...change } : entry)),
                );
              }}
              onRemove={
                drafts.length === 1
                  ? undefined
                  : () => {
                      setDrafts((current) => current.filter(({ draftId }) => draftId !== draft.draftId));
                    }
              }
            />
          );
        })}
        <Button
          variant="outline"
          className="self-start"
          disabled={drafts.length >= MAX_PRODUCTS}
          onClick={() => {
            setDrafts((current) => [...current, createDraft(nextId)]);
            setNextId(nextId + 1);
          }}
        >
          {t("addProduct")}
        </Button>
      </section>

      {coverage === undefined ? (
        <Card className="bg-surface shadow-none">
          <p>{t("empty")}</p>
        </Card>
      ) : (
        <CalculatorResults coverage={coverage} getProductName={getProductName} />
      )}

      <section className="flex flex-col gap-4">
        <h2 className="font-serif text-insight font-medium">{tCoverage("sourcesTitle")}</h2>
        <p className="text-meta text-muted-foreground">{tCoverage("sourcesHint")}</p>
        {(coverage?.ratesUsed ?? []).map((used) => {
          const rate = rates.get(used);
          const date = parseIsoDate(rate?.rateDate ?? "");
          return rate === undefined || !date.ok ? null : (
            <p key={`${rate.base}/${rate.quote}`} className="text-meta text-muted-foreground">
              {tCoverage("rateLine", {
                base: rate.base,
                quote: rate.quote,
                rate: formatDecimal(new Decimal(rate.rate), { locale: formatLocale }),
                date: formatIsoDate(date.value, { locale: formatLocale, dateStyle: "medium" }),
                source: getProviderLabel({ providerId: rate.source, language: locale }) ?? rate.source,
              })}
            </p>
          );
        })}
        <CoverageSources
          schemes={rules.schemes
            .filter(({ scheme }) => scheme.jurisdiction === jurisdictionCode)
            .flatMap(({ scheme }) => toRulesInForce(scheme))}
        />
      </section>
    </div>
  );
}
