// SPDX-License-Identifier: AGPL-3.0-only
import {
  calculateSharpeRatio,
  createRate,
  Decimal,
  fromPercent,
  isInstrumentType,
  parseCurrencyCode,
  type IsoDate,
  type Money,
} from "@tego/core";
import { findBusinessDayCalendar } from "@tego/db";
import { Button, Card, Input } from "@tego/ui";
import { getLocale, getTranslations } from "next-intl/server";
import { type ReactNode } from "react";

import { AddressSelector } from "../../../components/address-selector";
import { GlossaryTerm } from "../../../components/glossary/glossary-term";
import { AppShell } from "../../../components/shell/app-shell";
import { getServerEnv } from "../../../env";
import { createOwnerRepository } from "../../../features/accounts/owner-repository";
import { createReturnsRepository } from "../../../features/fixed-income/returns-repository";
import { createFxRateRepository } from "../../../features/fx/fx-rate-repository";
import { GuideLink } from "../../../features/guide/components/guide-link";
import { GainBar } from "../../../features/performance/components/gain-bar";
import {
  GAIN_GROUPINGS,
  getPeriodStart,
  parsePerformanceOptions,
  PERFORMANCE_PERIODS,
  riskFreeRateSchema,
} from "../../../features/performance/performance-options";
import { createPerformanceRepository } from "../../../features/performance/performance-repository";
import {
  getPerformance,
  groupGains,
  type Comparison,
} from "../../../features/performance/performance-service";
import { PrivateValue } from "../../../features/privacy/private-value";
import { listStoppedDeposits } from "../../../features/resolutions/claim-payment-service";
import { createResolutionRepository } from "../../../features/resolutions/resolution-repository";
import { createSettlementRepository } from "../../../features/resolutions/settlement-repository";
import { formatIsoDate } from "../../../i18n/format-iso-date";
import { formatMoney } from "../../../i18n/format-money";
import { formatPercent } from "../../../i18n/format-percent";
import { formatYearMonth } from "../../../i18n/format-year-month";
import { Link, redirect } from "../../../i18n/navigation";
import { FORMAT_LOCALE_BY_LOCALE } from "../../../i18n/routing";
import { getBusinessDate } from "../../../server/business-date";
import { getDatabase } from "../../../server/database";
import { getRequestTenantContext } from "../../../server/request-tenant-context";

export const dynamic = "force-dynamic";

type PerformancePageProps = {
  readonly searchParams: Promise<{
    readonly period?: string | string[];
    readonly by?: string | string[];
    readonly rate?: string | string[];
  }>;
};

const NOT_KNOWN = "–";

function getToneClass({ amount }: Money): string {
  if (amount.isZero()) return "";
  return amount.isNegative() ? "text-loss-foreground" : "text-gain-foreground";
}

/** What earned the most, how that compares with inflation or a product, and how much prices move. */
export default async function PerformancePage({ searchParams }: PerformancePageProps) {
  const locale = await getLocale();
  const context = await getRequestTenantContext();
  if (!context.ok) {
    redirect({ href: "/sign-in", locale });
    return null;
  }
  const env = getServerEnv();
  const baseCurrency = parseCurrencyCode(env.DEFAULT_BASE_CURRENCY);
  if (!baseCurrency.ok) throw new Error("DEFAULT_BASE_CURRENCY isn't a currency");
  const address = await searchParams;
  const { period, by } = parsePerformanceOptions(address);
  const typedRate = riskFreeRateSchema.safeParse(address.rate);
  const asOf = getBusinessDate({ now: new Date(), timeZone: env.BUSINESS_TIME_ZONE });
  const db = getDatabase();
  const performance = await getPerformance(
    context.value,
    { from: getPeriodStart(period, asOf), asOf },
    {
      performance: createPerformanceRepository(db),
      owners: createOwnerRepository(db),
      fxRates: createFxRateRepository(db),
      baseCurrency: baseCurrency.value,
      returns: createReturnsRepository(db),
      loadCalendar: (reference: Parameters<typeof findBusinessDayCalendar>[1]) =>
        findBusinessDayCalendar(db, reference),
      frozen: await listStoppedDeposits(context.value, {
        settlements: createSettlementRepository(db),
        resolutions: createResolutionRepository(db),
        asOf,
      }),
    },
  );

  const t = await getTranslations();
  const formatLocale = FORMAT_LOCALE_BY_LOCALE[locale];
  const money = (value: Money) => formatMoney(value, { locale: formatLocale });
  const signedMoney = (value: Money) => formatMoney(value, { locale: formatLocale, isSigned: true });
  const percent = (value: Decimal) =>
    formatPercent(createRate(value), { locale: formatLocale, maximumFractionDigits: 1 });
  const date = (value: IsoDate) => formatIsoDate(value, { locale: formatLocale, dateStyle: "medium" });
  const { gains, total, leftOut, inflation, comparisons, risks, withoutRisk } = performance;
  const groups = groupGains(gains, by);
  const largest = groups.reduce((max, { gain }) => Decimal.max(max, gain.amount.abs()), new Decimal(0));
  const kept = { period, by, ...(typedRate.success ? { rate: typedRate.data } : {}) };
  const hasYearlyReturn = risks.some(({ risk }) => risk.yearlyReturn !== undefined);

  const comparisonCard = (
    key: string,
    title: ReactNode,
    { from, value, indexValue, difference, yearly }: Comparison,
    labels: { readonly index: string; readonly note?: ReactNode },
  ) => (
    <Card key={key} className="flex flex-col gap-3">
      <h3 className="text-row-title font-semibold">{title}</h3>
      <p>
        <PrivateValue
          value={signedMoney(difference)}
          className={`text-insight font-semibold tabular-nums ${getToneClass(difference)}`}
        />
        <span className="block text-meta text-muted-foreground">
          {t("performance.differenceSince", { date: date(from) })}
        </span>
      </p>
      <dl className="flex flex-col gap-1 text-sm">
        {[
          { label: t("performance.yours"), amount: value, rate: yearly?.own },
          { label: labels.index, amount: indexValue, rate: yearly?.index },
        ].map(({ label, amount, rate }) => (
          <div key={label} className="flex items-baseline justify-between gap-4">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="text-right">
              <PrivateValue value={money(amount)} className="whitespace-nowrap tabular-nums" />
              {rate === undefined ? null : (
                <span className="block text-meta text-muted-foreground">
                  {t("performance.yearly", { rate: percent(rate) })}
                </span>
              )}
            </dd>
          </div>
        ))}
      </dl>
      {labels.note === undefined ? null : <p className="text-meta text-muted-foreground">{labels.note}</p>}
    </Card>
  );

  return (
    <AppShell>
      <Link href="/" className="text-sm text-brand-foreground underline-offset-4 hover:underline">
        {t("accounts.back")}
      </Link>
      <header className="mt-4 flex flex-col gap-1">
        <h1 className="font-serif text-page-title font-bold">{t("performance.title")}</h1>
        <p className="text-lead text-muted-foreground">{t("performance.lead")}</p>
        <GuideLink topic="net-worth" />
      </header>

      {groups.length === 0 && leftOut.length === 0 && risks.length === 0 && withoutRisk.length === 0 ? (
        <Card className="mt-8 bg-brand-soft shadow-none">
          <p>{t("performance.empty")}</p>
        </Card>
      ) : (
        <>
          <section className="mt-8 flex flex-col gap-4">
            <AddressSelector
              options={PERFORMANCE_PERIODS.map((value) => ({
                value,
                label: t(`performance.periods.${value}`),
              }))}
              value={period}
              label={t("performance.period")}
              path="/performance"
              parameter="period"
              keep={kept}
            />
            <h2 className="mt-4 font-serif text-insight font-medium">{t("performance.gains")}</h2>
            <AddressSelector
              options={GAIN_GROUPINGS.map((value) => ({
                value,
                label: t(`performance.groupings.${value}`),
              }))}
              value={by}
              label={t("performance.by")}
              path="/performance"
              parameter="by"
              keep={kept}
            />
            {groups.length === 0 ? (
              <p className="text-muted-foreground">{t("performance.noGains")}</p>
            ) : (
              <Card>
                <table className="w-full text-sm">
                  <caption className="sr-only">{t("performance.gains")}</caption>
                  <tbody>
                    {groups.map(({ key, name, gain }) => (
                      <tr key={key} className="border-b border-border">
                        <th scope="row" className="py-2 text-left font-normal">
                          {by === "type" && isInstrumentType(name) ? t(`instrumentTypes.${name}`) : name}
                        </th>
                        <td className="hidden w-1/3 px-4 py-2 sm:table-cell">
                          <GainBar
                            fraction={largest.isZero() ? 0 : gain.amount.dividedBy(largest).toNumber()}
                          />
                        </td>
                        <td className="py-2 pl-3 text-right">
                          <PrivateValue
                            value={signedMoney(gain)}
                            className={`whitespace-nowrap tabular-nums ${getToneClass(gain)}`}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="font-semibold">
                      <th scope="row" className="py-2 text-left font-semibold">
                        {t("performance.total")}
                      </th>
                      <td className="hidden sm:table-cell" />
                      <td className="py-2 pl-3 text-right">
                        <PrivateValue value={signedMoney(total)} className="whitespace-nowrap tabular-nums" />
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </Card>
            )}
            <p className="text-meta text-muted-foreground">
              {t("performance.gainsNote", { currency: baseCurrency.value })}
            </p>
            {(["missing_data", "missing_fx_rate"] as const).map((reason) => {
              const names = leftOut.filter((product) => product.reason === reason).map(({ name }) => name);
              return names.length === 0 ? null : (
                <p key={reason} className="text-meta text-uncovered-foreground">
                  {t(`performance.leftOut.${reason}`, { products: names.join(", ") })}
                </p>
              );
            })}
          </section>

          {inflation.length === 0 ? null : (
            <section className="mt-10 flex flex-col gap-4">
              <h2 className="font-serif text-insight font-medium">{t("performance.comparisons")}</h2>
              <p className="text-meta text-muted-foreground">{t("performance.comparisonsNote")}</p>
              <div className="grid gap-4 sm:grid-cols-2">
                {inflation.map(({ currency, result }) => {
                  const title = (
                    <>
                      <GlossaryTerm termKey="inflation" /> {t("performance.inCurrency", { currency })}
                    </>
                  );
                  if (result.status !== "compared") {
                    return (
                      <Card key={currency} className="flex flex-col gap-3">
                        <h3 className="text-row-title font-semibold">{title}</h3>
                        <p className="text-sm text-muted-foreground">
                          {t(`performance.inflationMissing.${result.status}`, { currency })}
                        </p>
                      </Card>
                    );
                  }
                  const source = t("performance.inflationSource", {
                    publisher: result.publisher,
                    month: formatYearMonth(result.lastMonth, { locale: formatLocale }),
                  });
                  return comparisonCard(currency, title, result.comparison, {
                    index: t("performance.withInflation"),
                    note:
                      result.sourceUrl === undefined ? (
                        source
                      ) : (
                        <a href={result.sourceUrl} className="underline underline-offset-4">
                          {source}
                        </a>
                      ),
                  });
                })}
                {comparisons.map(({ positionId, name, comparison }) =>
                  comparisonCard(positionId, name, comparison, {
                    index: t("performance.withProduct", { name }),
                    note: t("performance.productNote"),
                  }),
                )}
              </div>
            </section>
          )}

          {risks.length === 0 && withoutRisk.length === 0 ? null : (
            <section className="mt-10 flex flex-col gap-4">
              <h2 className="font-serif text-insight font-medium">{t("performance.risk")}</h2>
              {risks.length === 0 ? null : (
                <div className="grid gap-4 sm:grid-cols-2">
                  {risks.map(({ positionId, name, risk }) => {
                    const sharpe = typedRate.success
                      ? calculateSharpeRatio(risk, fromPercent(typedRate.data))
                      : undefined;
                    return (
                      <Card key={positionId} className="flex flex-col gap-3">
                        <h3 className="text-row-title font-semibold">
                          <Link href={`/investments/${positionId}`} className="hover:underline">
                            {name}
                          </Link>
                        </h3>
                        <dl className="flex flex-col gap-2 text-sm">
                          <div className="flex items-baseline justify-between gap-4">
                            <dt>
                              <GlossaryTerm termKey="volatility" />
                            </dt>
                            <dd className="tabular-nums">
                              {t("performance.yearly", { rate: percent(risk.volatility) })}
                            </dd>
                          </div>
                          <div className="flex items-baseline justify-between gap-4">
                            <dt>
                              <GlossaryTerm termKey="largestFall" />
                            </dt>
                            <dd className="text-right tabular-nums">
                              {risk.largestFall === undefined ? (
                                NOT_KNOWN
                              ) : (
                                <>
                                  {percent(risk.largestFall.fraction.negated())}
                                  <span className="block text-meta text-muted-foreground">
                                    {t("performance.dates", {
                                      from: date(risk.largestFall.from),
                                      to: date(risk.largestFall.to),
                                    })}
                                  </span>
                                </>
                              )}
                            </dd>
                          </div>
                          {sharpe === undefined ? null : (
                            <div className="flex items-baseline justify-between gap-4">
                              <dt>
                                <GlossaryTerm termKey="sharpeRatio" />
                              </dt>
                              <dd className="tabular-nums">
                                {new Intl.NumberFormat(formatLocale, { maximumFractionDigits: 2 }).format(
                                  sharpe.toNumber(),
                                )}
                              </dd>
                            </div>
                          )}
                        </dl>
                        <p className="text-meta text-muted-foreground">
                          {t("performance.riskDates", { from: date(risk.from), to: date(risk.to) })}
                        </p>
                      </Card>
                    );
                  })}
                </div>
              )}
              {hasYearlyReturn ? (
                <form className="flex flex-col gap-2 sm:max-w-sm">
                  <input type="hidden" name="period" value={period} />
                  <input type="hidden" name="by" value={by} />
                  <label htmlFor="risk-free-rate" className="text-sm font-medium">
                    {t("performance.riskFreeRate")}
                  </label>
                  <div className="flex gap-2">
                    <Input
                      id="risk-free-rate"
                      name="rate"
                      inputMode="decimal"
                      defaultValue={typeof address.rate === "string" ? address.rate : ""}
                      aria-describedby="risk-free-rate-hint"
                      aria-invalid={address.rate !== undefined && address.rate !== "" && !typedRate.success}
                    />
                    <Button type="submit" variant="outline">
                      {t("performance.calculate")}
                    </Button>
                  </div>
                  <p id="risk-free-rate-hint" className="text-meta text-muted-foreground">
                    {t("performance.riskFreeHint")}
                  </p>
                </form>
              ) : null}
              {withoutRisk.length === 0 ? null : (
                <p className="text-meta text-muted-foreground">
                  {t("performance.withoutRisk", { products: withoutRisk.join(", ") })}
                </p>
              )}
            </section>
          )}
          <p className="mt-10 text-meta text-muted-foreground">{t("performance.note")}</p>
        </>
      )}
    </AppShell>
  );
}
