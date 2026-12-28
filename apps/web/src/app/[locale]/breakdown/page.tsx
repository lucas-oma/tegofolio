// SPDX-License-Identifier: AGPL-3.0-only
import { isInstrumentType, negateMoney, parseCurrencyCode, type Money, type Rate } from "@tego/core";
import { buttonVariants, Card } from "@tego/ui";
import { getLocale, getTranslations } from "next-intl/server";

import { AddressSelector } from "../../../components/address-selector";
import { AppShell } from "../../../components/shell/app-shell";
import { getServerEnv } from "../../../env";
import {
  BREAKDOWN_DIMENSIONS,
  BREAKDOWN_KEYS,
  COVERAGE_PARTS,
  parseBreakdownDimension,
} from "../../../features/breakdown/breakdown-dimension";
import { getBreakdown, type HouseholdBreakdown } from "../../../features/breakdown/breakdown-service";
import { BreakdownBar, getPartColor } from "../../../features/breakdown/components/breakdown-bar";
import { GuideLink } from "../../../features/guide/components/guide-link";
import { getHouseholdCoverage } from "../../../features/insurance-coverage/coverage-service";
import { createCoverageDependencies } from "../../../features/insurance-coverage/create-coverage-dependencies";
import { PrivateValue } from "../../../features/privacy/private-value";
import { getCountryName } from "../../../features/products/country-options";
import { formatMoney } from "../../../i18n/format-money";
import { formatPercent } from "../../../i18n/format-percent";
import { Link, redirect } from "../../../i18n/navigation";
import { FORMAT_LOCALE_BY_LOCALE } from "../../../i18n/routing";
import { getBusinessDate } from "../../../server/business-date";
import { getDatabase } from "../../../server/database";
import { getRequestTenantContext } from "../../../server/request-tenant-context";

export const dynamic = "force-dynamic";

type BreakdownPageProps = { readonly searchParams: Promise<{ readonly by?: string | string[] }> };

/** What the household owns, divided by type, currency, country, institution or insurance. */
export default async function BreakdownPage({ searchParams }: BreakdownPageProps) {
  const locale = await getLocale();
  const context = await getRequestTenantContext();
  if (!context.ok) {
    redirect({ href: "/sign-in", locale });
    return null;
  }
  const env = getServerEnv();
  const baseCurrency = parseCurrencyCode(env.DEFAULT_BASE_CURRENCY);
  if (!baseCurrency.ok) throw new Error("DEFAULT_BASE_CURRENCY isn't a currency");
  const dimension = parseBreakdownDimension((await searchParams).by);
  const db = getDatabase();
  const dependencies = createCoverageDependencies(
    db,
    getBusinessDate({ now: new Date(), timeZone: env.BUSINESS_TIME_ZONE }),
  );
  const coverage = await getHouseholdCoverage(context.value, dependencies);
  if (!coverage.ok) throw new Error(coverage.error.code);
  const breakdown = await getBreakdown(context.value, coverage.value, dimension, {
    baseCurrency: baseCurrency.value,
    fxRates: dependencies.fxRates,
  });

  const t = await getTranslations();
  const formatLocale = FORMAT_LOCALE_BY_LOCALE[locale];
  const money = (value: Money) => formatMoney(value, { locale: formatLocale });
  const percent = (value: Rate | undefined) =>
    value === undefined ? "" : formatPercent(value, { locale: formatLocale, maximumFractionDigits: 1 });
  const nameOf = (key: string, institutionNames: HouseholdBreakdown["institutionNames"]): string => {
    const special = Object.values(BREAKDOWN_KEYS).find((candidate) => candidate === key);
    if (special !== undefined) return t(`breakdown.keys.${special}`);
    switch (dimension) {
      case "type":
        return isInstrumentType(key) ? t(`instrumentTypes.${key}`) : key;
      case "currency":
        return key;
      case "country":
        return getCountryName(key, locale);
      case "institution":
        return institutionNames.get(key) ?? key;
      case "coverage": {
        const part = COVERAGE_PARTS.find((candidate) => candidate === key);
        return part === undefined ? key : t(`breakdown.coverageParts.${part}`);
      }
    }
  };
  const currencies = breakdown.ok ? undefined : breakdown.error.details?.["currencies"];

  return (
    <AppShell>
      <Link href="/" className="text-sm text-brand-foreground underline-offset-4 hover:underline">
        {t("accounts.back")}
      </Link>
      <header className="mt-4 flex flex-col gap-1">
        <h1 className="font-serif text-page-title font-bold">{t("breakdown.title")}</h1>
        <p className="text-lead text-muted-foreground">
          {t("breakdown.lead", { currency: baseCurrency.value })}
        </p>
        <GuideLink topic="net-worth" />
      </header>

      {!breakdown.ok ? (
        <Card className="mt-8 flex flex-col items-start gap-3 bg-uncovered-soft shadow-none">
          <p className="text-uncovered-foreground">
            {t("breakdown.missingRate", {
              currencies: Array.isArray(currencies) ? currencies.map(String).join(", ") : "",
            })}
          </p>
          <Link href="/net-worth" className={buttonVariants({ variant: "outline", size: "small" })}>
            {t("breakdown.addRate")}
          </Link>
        </Card>
      ) : breakdown.value.parts.length === 0 ? (
        <Card className="mt-8 bg-brand-soft shadow-none">
          <p>{t("breakdown.empty")}</p>
        </Card>
      ) : (
        <section className="mt-8 flex flex-col gap-4">
          <AddressSelector
            options={BREAKDOWN_DIMENSIONS.map((value) => ({
              value,
              label: t(`breakdown.dimensions.${value}`),
            }))}
            value={dimension}
            label={t("breakdown.by")}
            path="/breakdown"
            parameter="by"
          />
          <p className="text-meta text-muted-foreground">{t(`breakdown.hints.${dimension}`)}</p>
          <Card className="flex flex-col gap-6">
            <BreakdownBar
              shares={breakdown.value.parts.map(({ share }) => share?.toNumber() ?? 0)}
              label={t("breakdown.chart", {
                parts: breakdown.value.parts
                  .map(({ key, share }) =>
                    `${nameOf(key, breakdown.value.institutionNames)} ${percent(share)}`.trim(),
                  )
                  .join(", "),
              })}
            />
            <table className="w-full text-sm">
              <thead>
                <tr className="text-right text-overline tracking-[0.06em] text-subtle-foreground uppercase">
                  <th scope="col" className="py-1 text-left font-medium">
                    {t("breakdown.part")}
                  </th>
                  <th scope="col" className="py-1 pl-3 font-medium">
                    {t("breakdown.share")}
                  </th>
                  <th scope="col" className="py-1 pl-3 font-medium">
                    {t("breakdown.amount")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {breakdown.value.parts.map(({ key, total, share }, index) => (
                  <tr key={key} className="border-t border-border">
                    <th scope="row" className="py-2 text-left font-normal">
                      <span className="flex items-baseline gap-2">
                        <span
                          aria-hidden="true"
                          className="size-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: getPartColor(index) }}
                        />
                        {nameOf(key, breakdown.value.institutionNames)}
                      </span>
                    </th>
                    <td className="py-2 pl-3 text-right text-muted-foreground tabular-nums">
                      {percent(share)}
                    </td>
                    <td className="py-2 pl-3 text-right">
                      <PrivateValue value={money(total)} className="whitespace-nowrap tabular-nums" />
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                {[
                  { label: t("breakdown.owned"), value: money(breakdown.value.owned), isShown: true },
                  {
                    label: t("breakdown.debts"),
                    value: money(negateMoney(breakdown.value.debts)),
                    isShown: !breakdown.value.debts.amount.isZero(),
                  },
                  {
                    label: t("breakdown.netWorth"),
                    value: money(breakdown.value.netWorth),
                    isShown: !breakdown.value.debts.amount.isZero(),
                  },
                ]
                  .filter(({ isShown }) => isShown)
                  .map(({ label, value }) => (
                    <tr key={label} className="border-t border-border font-semibold">
                      <th scope="row" colSpan={2} className="py-2 text-left font-semibold">
                        {label}
                      </th>
                      <td className="py-2 pl-3 text-right">
                        <PrivateValue value={value} className="whitespace-nowrap tabular-nums" />
                      </td>
                    </tr>
                  ))}
              </tfoot>
            </table>
          </Card>
          {breakdown.value.missingValues.length === 0 ? null : (
            <p className="text-meta text-muted-foreground">
              {t("breakdown.missingValue", { products: breakdown.value.missingValues.join(", ") })}
            </p>
          )}
        </section>
      )}
    </AppShell>
  );
}
