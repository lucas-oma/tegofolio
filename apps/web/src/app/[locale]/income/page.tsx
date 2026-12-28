// SPDX-License-Identifier: AGPL-3.0-only
import { isZeroMoney, type Money } from "@tego/core";
import { Card } from "@tego/ui";
import { getLocale, getTranslations } from "next-intl/server";

import { AppShell } from "../../../components/shell/app-shell";
import { getServerEnv } from "../../../env";
import { createOwnerRepository } from "../../../features/accounts/owner-repository";
import { createCalendarRepository } from "../../../features/fixed-income/calendar-repository";
import { GuideLink } from "../../../features/guide/components/guide-link";
import { IncomeChart } from "../../../features/income/components/income-chart";
import { createIncomeRepository } from "../../../features/income/income-repository";
import { getIncome } from "../../../features/income/income-service";
import { PrivateValue } from "../../../features/privacy/private-value";
import { createResolutionRepository } from "../../../features/resolutions/resolution-repository";
import { formatMoney } from "../../../i18n/format-money";
import { formatYearMonth } from "../../../i18n/format-year-month";
import { Link, redirect } from "../../../i18n/navigation";
import { FORMAT_LOCALE_BY_LOCALE } from "../../../i18n/routing";
import { getBusinessDate } from "../../../server/business-date";
import { getDatabase } from "../../../server/database";
import { getRequestTenantContext } from "../../../server/request-tenant-context";

export const dynamic = "force-dynamic";

const NO_INCOME = "–";
const HEADER_ROW = "text-right text-overline tracking-[0.06em] text-subtle-foreground uppercase";

/** Interest and dividends received by month and year, and the interest expected, per currency. */
export default async function IncomePage() {
  const locale = await getLocale();
  const context = await getRequestTenantContext();
  if (!context.ok) {
    redirect({ href: "/sign-in", locale });
    return null;
  }
  const db = getDatabase();
  const income = await getIncome(context.value, {
    income: createIncomeRepository(db),
    calendar: createCalendarRepository(db),
    owners: createOwnerRepository(db),
    resolutions: createResolutionRepository(db),
    asOf: getBusinessDate({ now: new Date(), timeZone: getServerEnv().BUSINESS_TIME_ZONE }),
  });
  const t = await getTranslations();
  const formatLocale = FORMAT_LOCALE_BY_LOCALE[locale];
  const money = (value: Money) => formatMoney(value, { locale: formatLocale });
  const cell = (value: Money) => (
    <td className="py-2 pl-3 text-right">
      {isZeroMoney(value) ? (
        <span className="text-subtle-foreground">{NO_INCOME}</span>
      ) : (
        <PrivateValue value={money(value)} className="tabular-nums" />
      )}
    </td>
  );
  const head = (label: string) => (
    <th scope="col" className="py-1 pl-3 font-medium first:pl-0 first:text-left">
      {label}
    </th>
  );

  return (
    <AppShell>
      <Link href="/" className="text-sm text-brand-foreground underline-offset-4 hover:underline">
        {t("accounts.back")}
      </Link>
      <header className="mt-4 flex flex-col gap-1">
        <h1 className="font-serif text-page-title font-bold">{t("income.title")}</h1>
        <p className="text-lead text-muted-foreground">{t("income.lead")}</p>
        <GuideLink topic="net-worth" />
      </header>

      {income.length === 0 ? (
        <Card className="mt-8 bg-brand-soft shadow-none">
          <p>{t("income.empty")}</p>
        </Card>
      ) : (
        income.map(({ currency, months, recent, upcoming, years }) => (
          <section key={currency} className="mt-8 flex flex-col gap-4">
            <h2 className="font-serif text-insight font-medium">{currency}</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              {[
                { label: t("income.recent"), value: recent },
                { label: t("income.upcoming"), value: upcoming },
              ].map(({ label, value }) => (
                <Card key={label} className="flex flex-col gap-1">
                  <span className="text-meta text-muted-foreground">{label}</span>
                  <PrivateValue value={money(value)} className="text-insight font-semibold tabular-nums" />
                </Card>
              ))}
            </div>
            <Card>
              <IncomeChart
                label={t("income.chart", { currency })}
                receivedLabel={t("income.received")}
                expectedLabel={t("income.expected")}
                hiddenAmount={t("shell.privacy.hidden")}
                bars={months.map(({ month, received, expected }) => ({
                  month,
                  label: formatYearMonth(month, { locale: formatLocale, style: "short" }),
                  received: received.amount.toNumber(),
                  expected: expected.amount.toNumber(),
                  formattedReceived: money(received),
                  formattedExpected: money(expected),
                }))}
              />
            </Card>
            {years.length === 0 ? null : (
              <Card>
                <table className="w-full text-sm">
                  <caption className="pb-2 text-left text-row-title font-semibold">
                    {t("income.byYear")}
                  </caption>
                  <thead>
                    <tr className={HEADER_ROW}>
                      {head(t("income.year"))}
                      {head(t("income.interest"))}
                      {head(t("income.dividends"))}
                      {head(t("income.total"))}
                    </tr>
                  </thead>
                  <tbody>
                    {years.map(({ year, interest, dividends, total }) => (
                      <tr key={year} className="border-t border-border">
                        <td className="py-2">{year}</td>
                        {cell(interest)}
                        {cell(dividends)}
                        {cell(total)}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Card>
            )}
            <details>
              <summary className="cursor-pointer text-sm font-medium">{t("income.byMonth")}</summary>
              <Card className="mt-4">
                <table className="w-full text-sm">
                  <caption className="sr-only">{t("income.chart", { currency })}</caption>
                  <thead>
                    <tr className={HEADER_ROW}>
                      {head(t("income.month"))}
                      {head(t("income.received"))}
                      {head(t("income.expected"))}
                    </tr>
                  </thead>
                  <tbody>
                    {months
                      .filter(({ received, expected }) => !isZeroMoney(received) || !isZeroMoney(expected))
                      .map(({ month, received, expected }) => (
                        <tr key={month} className="border-t border-border">
                          <td className="py-2 first-letter:uppercase">
                            {formatYearMonth(month, { locale: formatLocale })}
                          </td>
                          {cell(received)}
                          {cell(expected)}
                        </tr>
                      ))}
                  </tbody>
                </table>
              </Card>
            </details>
          </section>
        ))
      )}
      <div className="mt-8 flex flex-col items-start gap-2">
        <p className="text-meta text-muted-foreground">{t("income.note")}</p>
        <Link href="/calendar" className="text-sm text-brand-foreground underline-offset-4 hover:underline">
          {t("income.calendar")}
        </Link>
      </div>
    </AppShell>
  );
}
