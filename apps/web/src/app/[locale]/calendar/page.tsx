// SPDX-License-Identifier: AGPL-3.0-only
import { createMoney, type CashflowStatus, type Money } from "@tego/core";
import { Card, StatusPill, Tray, type StatusPillProps } from "@tego/ui";
import { getLocale, getTranslations } from "next-intl/server";

import { GlossaryTerm } from "../../../components/glossary/glossary-term";
import { AppShell } from "../../../components/shell/app-shell";
import { getServerEnv } from "../../../env";
import {
  createCalendarRepository,
  type CalendarPayment,
} from "../../../features/fixed-income/calendar-repository";
import { MaturityLadderChart } from "../../../features/fixed-income/components/maturity-ladder-chart";
import {
  groupIncomeCalendar,
  groupMaturityLadder,
  listMonthsBetween,
} from "../../../features/fixed-income/group-calendar";
import { GuideLink } from "../../../features/guide/components/guide-link";
import { PrivateValue } from "../../../features/privacy/private-value";
import {
  createResolutionRepository,
  isPaymentPaused,
} from "../../../features/resolutions/resolution-repository";
import { formatIsoDate } from "../../../i18n/format-iso-date";
import { formatMoney } from "../../../i18n/format-money";
import { formatYearMonth } from "../../../i18n/format-year-month";
import { Link, redirect } from "../../../i18n/navigation";
import { FORMAT_LOCALE_BY_LOCALE } from "../../../i18n/routing";
import { getBusinessDate } from "../../../server/business-date";
import { getDatabase } from "../../../server/database";
import { getRequestTenantContext } from "../../../server/request-tenant-context";

export const dynamic = "force-dynamic";

const TONE_BY_STATUS: Record<CashflowStatus, NonNullable<StatusPillProps["tone"]>> = {
  expected: "neutral",
  paid: "gain",
  partial: "uncovered",
  late: "uncovered",
  missed: "loss",
  cancelled: "neutral",
};

/** Income calendar (the next 12 months, overdue first) and maturity ladder, from expected payments. */
export default async function CalendarPage() {
  const locale = await getLocale();
  const context = await getRequestTenantContext();
  if (!context.ok) {
    redirect({ href: "/sign-in", locale });
    return null;
  }
  const t = await getTranslations();
  const formatLocale = FORMAT_LOCALE_BY_LOCALE[locale];
  const today = getBusinessDate({ now: new Date(), timeZone: getServerEnv().BUSINESS_TIME_ZONE });
  const db = getDatabase();
  const all = await createCalendarRepository(db).listPayments(context.value.tenantId);
  const stopped = await createResolutionRepository(db).listStoppedPositions(context.value.tenantId, today);
  const paused = all.filter((payment) => payment.status !== "paid" && isPaymentPaused(stopped, payment));
  const payments = all.filter((payment) => !paused.includes(payment));
  const income = groupIncomeCalendar(payments, today);
  const ladder = groupMaturityLadder(payments, today);
  const money = (value: Money) => formatMoney(value, { locale: formatLocale });
  const joined = (amounts: readonly Money[]) => amounts.map(money).join(" · ");
  const ladderCurrencies = [
    ...new Set(
      ladder.flatMap(({ principalByCurrency }) => principalByCurrency.map(({ currency }) => currency)),
    ),
  ];

  const paymentRow = (payment: CalendarPayment, isPaused = false) => (
    <Card key={payment.id} className="flex flex-wrap items-center justify-between gap-4">
      <div className="flex flex-col gap-0.5">
        <Link
          href={`/positions/${payment.positionId}`}
          className="text-row-title font-semibold underline-offset-4 hover:underline"
        >
          {payment.depositName}
        </Link>
        <span className="flex flex-wrap items-center gap-1.5 text-meta text-muted-foreground">
          <span>{formatIsoDate(payment.dueDate, { locale: formatLocale, dateStyle: "medium" })}</span>
          <span aria-hidden="true" className="size-1 rounded-full bg-subtle-foreground" />
          <span>
            {payment.kind === "coupon" ? <GlossaryTerm termKey="coupon" /> : t("deposits.kinds.principal")}
          </span>
        </span>
      </div>
      <div className="flex flex-col items-end gap-1">
        <PrivateValue value={money(payment.amount)} className="font-semibold tabular-nums" />
        <StatusPill tone={isPaused ? "neutral" : TONE_BY_STATUS[payment.status]}>
          {isPaused ? t("resolutions.paused") : t(`deposits.statuses.${payment.status}`)}
        </StatusPill>
      </div>
    </Card>
  );

  return (
    <AppShell>
      <header className="flex flex-col gap-1">
        <h1 className="font-serif text-page-title font-bold">{t("calendar.title")}</h1>
        <p className="text-lead text-muted-foreground">{t("calendar.lead")}</p>
        <GuideLink topic="accounts" />
        <Link
          href="/rollovers"
          className="self-start text-sm text-brand-foreground underline-offset-4 hover:underline"
        >
          {t("rollovers.view")}
        </Link>
      </header>

      {income.overdue.length === 0 ? null : (
        <section className="mt-10 flex flex-col gap-4">
          <h2 className="font-serif text-insight font-medium">{t("calendar.overdue")}</h2>
          <Tray className="flex flex-col gap-2">{income.overdue.map((payment) => paymentRow(payment))}</Tray>
        </section>
      )}

      {paused.length === 0 ? null : (
        <section className="mt-10 flex flex-col gap-4">
          <div className="flex flex-col gap-1">
            <h2 className="font-serif text-insight font-medium">{t("resolutions.pausedTitle")}</h2>
            <p className="text-meta text-muted-foreground">{t("resolutions.pausedLead")}</p>
          </div>
          <Tray className="flex flex-col gap-2">{paused.map((payment) => paymentRow(payment, true))}</Tray>
        </section>
      )}

      <section className="mt-10 flex flex-col gap-6">
        <h2 className="font-serif text-insight font-medium">{t("calendar.income")}</h2>
        {income.months.length === 0 ? (
          <Card className="bg-brand-soft shadow-none">
            <p>{t("calendar.emptyIncome")}</p>
          </Card>
        ) : (
          income.months.map((month) => (
            <div key={month.month} className="flex flex-col gap-3">
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <h3 className="text-row-title font-semibold first-letter:uppercase">
                  {formatYearMonth(month.month, { locale: formatLocale })}
                </h3>
                <div className="flex flex-col items-end text-meta text-muted-foreground">
                  {month.interestByCurrency.length === 0 ? null : (
                    <PrivateValue
                      value={t("calendar.interestTotal", { amounts: joined(month.interestByCurrency) })}
                      className="tabular-nums"
                    />
                  )}
                  {month.principalByCurrency.length === 0 ? null : (
                    <PrivateValue
                      value={t("calendar.principalTotal", { amounts: joined(month.principalByCurrency) })}
                      className="tabular-nums"
                    />
                  )}
                </div>
              </div>
              <Tray className="flex flex-col gap-2">
                {month.payments.map((payment) => paymentRow(payment))}
              </Tray>
            </div>
          ))
        )}
      </section>

      <section className="mt-12 flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <h2 className="font-serif text-insight font-medium">{t("calendar.ladder")}</h2>
          <p className="text-meta text-muted-foreground">{t("calendar.ladderLead")}</p>
        </div>
        {ladderCurrencies.length === 0 ? (
          <Card className="bg-brand-soft shadow-none">
            <p>{t("calendar.emptyLadder")}</p>
          </Card>
        ) : (
          ladderCurrencies.map((currency, index) => {
            const rungs = ladder.flatMap(({ month, principalByCurrency }) => {
              const amount = principalByCurrency.find((money) => money.currency === currency);
              return amount === undefined ? [] : [{ month, amount }];
            });
            return (
              <Card key={currency} className="flex flex-col gap-4">
                <h3 className="text-row-title font-semibold">{currency}</h3>
                <MaturityLadderChart
                  label={t("calendar.ladderChart", { currency })}
                  hiddenAmount={t("shell.privacy.hidden")}
                  color={`var(--category-${String((index % 8) + 1)})`}
                  bars={listMonthsBetween(rungs[0]?.month ?? "", rungs.at(-1)?.month ?? "").map((month) => {
                    const amount = rungs.find((rung) => rung.month === month)?.amount;
                    return {
                      month,
                      label: formatYearMonth(month, { locale: formatLocale, style: "short" }),
                      height: amount === undefined ? 0 : amount.amount.toNumber(),
                      formatted: amount === undefined ? money(createMoney("0", currency)) : money(amount),
                    };
                  })}
                />
                <table className="w-full text-sm">
                  <caption className="sr-only">{t("calendar.ladderTable", { currency })}</caption>
                  <thead>
                    <tr className="text-left text-overline tracking-[0.06em] text-subtle-foreground uppercase">
                      <th scope="col" className="py-1 font-medium">
                        {t("calendar.month")}
                      </th>
                      <th scope="col" className="py-1 text-right font-medium">
                        {t("calendar.amount")}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {rungs.map(({ month, amount }) => (
                      <tr key={month} className="border-t border-border">
                        <td className="py-2 first-letter:uppercase">
                          {formatYearMonth(month, { locale: formatLocale })}
                        </td>
                        <td className="py-2 text-right">
                          <PrivateValue value={money(amount)} className="tabular-nums" />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Card>
            );
          })
        )}
      </section>
    </AppShell>
  );
}
