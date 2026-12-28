// SPDX-License-Identifier: AGPL-3.0-only
import { parseCurrencyCode, subtractMoney, type IsoDate } from "@tego/core";
import { Card } from "@tego/ui";
import { getLocale, getTranslations } from "next-intl/server";

import { AddressSelector } from "../../../components/address-selector";
import { AppShell } from "../../../components/shell/app-shell";
import { getServerEnv } from "../../../env";
import { createBalanceRepository } from "../../../features/balances/balance-repository";
import { SetRateForm } from "../../../features/fx/components/set-rate-form";
import { GuideLink } from "../../../features/guide/components/guide-link";
import { createCoverageDependencies } from "../../../features/insurance-coverage/create-coverage-dependencies";
import { NetWorthChart } from "../../../features/net-worth/components/net-worth-chart";
import {
  HISTORY_RANGES,
  MONTHS_BY_HISTORY_RANGE,
  parseHistoryRange,
} from "../../../features/net-worth/history-range";
import {
  getNetWorthHistory,
  type NetWorthPoint,
} from "../../../features/net-worth/net-worth-history-service";
import { PrivateValue } from "../../../features/privacy/private-value";
import { formatIsoDate } from "../../../i18n/format-iso-date";
import { formatMoney } from "../../../i18n/format-money";
import { formatYearMonth } from "../../../i18n/format-year-month";
import { Link, redirect } from "../../../i18n/navigation";
import { FORMAT_LOCALE_BY_LOCALE } from "../../../i18n/routing";
import { getBusinessDate } from "../../../server/business-date";
import { getDatabase } from "../../../server/database";
import { getRequestTenantContext } from "../../../server/request-tenant-context";

export const dynamic = "force-dynamic";

type NetWorthPageProps = { readonly searchParams: Promise<{ readonly range?: string | string[] }> };

/** Net worth at the end of each month, what was missing in each, and exchange rates for past dates. */
export default async function NetWorthPage({ searchParams }: NetWorthPageProps) {
  const locale = await getLocale();
  const context = await getRequestTenantContext();
  if (!context.ok) {
    redirect({ href: "/sign-in", locale });
    return null;
  }
  const env = getServerEnv();
  const baseCurrency = parseCurrencyCode(env.DEFAULT_BASE_CURRENCY);
  if (!baseCurrency.ok) throw new Error("DEFAULT_BASE_CURRENCY isn't a currency");
  const range = parseHistoryRange((await searchParams).range);
  const today = getBusinessDate({ now: new Date(), timeZone: env.BUSINESS_TIME_ZONE });
  const db = getDatabase();
  const points = await getNetWorthHistory(context.value, {
    ...createCoverageDependencies(db, today),
    baseCurrency: baseCurrency.value,
    months: MONTHS_BY_HISTORY_RANGE[range],
  });
  const positions = await createBalanceRepository(db).listPositionsWithLatestBalance(context.value.tenantId);
  const foreignCurrencies = [
    ...new Set([
      ...positions.map(({ instrument }) => instrument.currency),
      ...points.flatMap(({ missingCurrencies }) => missingCurrencies),
    ]),
  ]
    .filter((currency) => currency !== baseCurrency.value)
    .sort();

  const t = await getTranslations();
  const formatLocale = FORMAT_LOCALE_BY_LOCALE[locale];
  const date = (value: IsoDate) => formatIsoDate(value, { locale: formatLocale, dateStyle: "medium" });
  const describe = ({ missingCurrencies, missingValues, hasOldRate }: NetWorthPoint): string | undefined => {
    const notes = [
      missingCurrencies.length === 0
        ? undefined
        : t("netWorth.history.missingRate", { currencies: missingCurrencies.join(", ") }),
      missingValues.length === 0
        ? undefined
        : t("netWorth.history.missingValue", { products: missingValues.join(", ") }),
      hasOldRate ? t("netWorth.history.oldRate") : undefined,
    ].filter((note) => note !== undefined);
    return notes.length === 0 ? undefined : notes.join(" ");
  };
  const amountOf = ({ total }: NetWorthPoint) =>
    total === undefined ? t("netWorth.history.unknown") : formatMoney(total, { locale: formatLocale });

  const known = points.flatMap(({ date: day, total }) => (total === undefined ? [] : [{ day, total }]));
  const [first] = known;
  // Only today's: an older amount would look current.
  const last = known.find(({ day }) => day === today);
  const change =
    first === undefined || last === undefined || first.day === last.day
      ? undefined
      : { since: first.day, amount: subtractMoney(last.total, first.total) };

  return (
    <AppShell>
      <Link href="/" className="text-sm text-brand-foreground underline-offset-4 hover:underline">
        {t("accounts.back")}
      </Link>
      <header className="mt-4 flex flex-col gap-1">
        <h1 className="font-serif text-page-title font-bold">{t("netWorth.history.title")}</h1>
        <p className="text-lead text-muted-foreground">{t("netWorth.history.lead")}</p>
        <GuideLink topic="net-worth" />
      </header>

      {points.length === 0 ? (
        <Card className="mt-8 bg-brand-soft shadow-none">
          <p>{t("netWorth.history.empty")}</p>
        </Card>
      ) : (
        <>
          <section className="mt-8 flex flex-col gap-4">
            {last === undefined ? null : (
              <div className="flex flex-col gap-1">
                <PrivateValue
                  value={formatMoney(last.total, { locale: formatLocale })}
                  className="text-balance tabular-nums"
                />
                {change === undefined ? null : (
                  <p className="text-sm">
                    <PrivateValue
                      value={formatMoney(change.amount, { locale: formatLocale, isSigned: true })}
                      className={`font-semibold tabular-nums ${change.amount.amount.isZero() ? "" : change.amount.amount.isNegative() ? "text-loss-foreground" : "text-gain-foreground"}`}
                    />{" "}
                    <span className="text-muted-foreground">
                      {t("netWorth.history.since", { date: date(change.since) })}
                    </span>
                  </p>
                )}
                <p className="text-meta text-muted-foreground">{t("netWorth.history.changeNote")}</p>
              </div>
            )}
            <AddressSelector
              options={HISTORY_RANGES.map((value) => ({ value, label: t(`ranges.${value}`) }))}
              value={range}
              label={t("ranges.label")}
              path="/net-worth"
              parameter="range"
            />
            <Card>
              <NetWorthChart
                label={t("netWorth.history.chart")}
                hiddenAmount={t("shell.privacy.hidden")}
                points={points.map((point) => ({
                  date: point.date,
                  label: formatYearMonth(point.date.slice(0, 7), { locale: formatLocale, style: "short" }),
                  fullDate: date(point.date),
                  height: point.total?.amount.toNumber() ?? null,
                  formatted: amountOf(point),
                  note: describe(point),
                }))}
              />
              {points.some((point) => point.total !== undefined && describe(point) !== undefined) ? (
                <p className="mt-2 text-meta text-muted-foreground">{t("netWorth.history.hollowPoints")}</p>
              ) : null}
            </Card>
          </section>

          <section className="mt-10 flex flex-col gap-4">
            <h2 className="font-serif text-insight font-medium">{t("netWorth.history.byMonth")}</h2>
            <Card>
              <table className="w-full text-sm">
                <caption className="sr-only">{t("netWorth.history.chart")}</caption>
                <thead>
                  <tr className="text-left text-overline tracking-[0.06em] text-subtle-foreground uppercase">
                    <th scope="col" className="py-1 font-medium">
                      {t("netWorth.history.date")}
                    </th>
                    <th scope="col" className="py-1 text-right font-medium">
                      {t("netWorth.history.amount")}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {points.toReversed().map((point) => (
                    <tr key={point.date} className="border-t border-border align-top">
                      <td className="py-2 pr-4">
                        {date(point.date)}
                        {describe(point) === undefined ? null : (
                          <span className="block text-meta text-muted-foreground">{describe(point)}</span>
                        )}
                      </td>
                      <td className="py-2 text-right">
                        {point.total === undefined ? (
                          <span className="text-muted-foreground">{amountOf(point)}</span>
                        ) : (
                          <PrivateValue value={amountOf(point)} className="tabular-nums" />
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          </section>
        </>
      )}

      {foreignCurrencies.length === 0 ? null : (
        <section className="mt-10 flex flex-col gap-4">
          <div className="flex flex-col gap-1">
            <h2 className="font-serif text-insight font-medium">{t("netWorth.history.ratesTitle")}</h2>
            <p className="text-meta text-muted-foreground">{t("netWorth.history.ratesLead")}</p>
          </div>
          <Card className="flex flex-col gap-4">
            {foreignCurrencies.map((currency) => (
              <SetRateForm
                key={currency}
                currency={currency}
                baseCurrency={baseCurrency.value}
                today={today}
              />
            ))}
          </Card>
        </section>
      )}
    </AppShell>
  );
}
