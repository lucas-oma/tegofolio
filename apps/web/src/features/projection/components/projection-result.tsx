// SPDX-License-Identifier: AGPL-3.0-only
"use client";

import { createMoney, type CurrencyCode, type Decimal, type ProjectionPoint } from "@tego/core";
import { Card } from "@tego/ui";
import { useLocale, useTranslations } from "next-intl";

import { formatIsoDate } from "../../../i18n/format-iso-date";
import { formatMoney } from "../../../i18n/format-money";
import { formatYearMonth } from "../../../i18n/format-year-month";
import { FORMAT_LOCALE_BY_LOCALE } from "../../../i18n/routing";
import { NetWorthChart } from "../../net-worth/components/net-worth-chart";
import { usePrivacy } from "../../privacy/privacy-provider";
import { PrivateValue } from "../../privacy/private-value";

type ProjectionResultProps = {
  readonly currency: CurrencyCode;
  /** One per month, today first. */
  readonly points: readonly ProjectionPoint[];
  readonly chartLabel: string;
  /** What adds up to the last point. */
  readonly parts: readonly { readonly label: string; readonly amount: Decimal; readonly isChange: boolean }[];
};

/** Where an estimate ends, how it gets there and what it's made of. */
export function ProjectionResult({ currency, points, chartLabel, parts }: ProjectionResultProps) {
  const t = useTranslations("projection");
  const tPrivacy = useTranslations("shell.privacy");
  const { isPrivate } = usePrivacy();
  const formatLocale = FORMAT_LOCALE_BY_LOCALE[useLocale()];
  const last = points.at(-1);
  if (last === undefined) return null;
  const money = (amount: Decimal, isSigned = false) =>
    formatMoney(createMoney(amount, currency), { locale: formatLocale, isSigned });
  // Every month of a single year; otherwise one row per year.
  const rows = points.length <= 13 ? points : points.filter((_, index) => index % 12 === 0);

  return (
    <>
      <section className="flex flex-col gap-4">
        <div className="flex flex-col gap-1" aria-live="polite">
          <h2 className="text-sm text-muted-foreground">
            {t("result", { date: formatIsoDate(last.date, { locale: formatLocale, dateStyle: "long" }) })}
          </h2>
          <PrivateValue value={money(last.total)} className="text-balance tabular-nums" />
          {last.inTodaysMoney === undefined ? null : (
            <p className="text-sm">
              <PrivateValue value={money(last.inTodaysMoney)} className="font-semibold tabular-nums" />{" "}
              <span className="text-muted-foreground">{t("inTodaysMoney")}</span>
            </p>
          )}
        </div>
        <Card>
          <NetWorthChart
            label={chartLabel}
            hiddenAmount={tPrivacy("hidden")}
            points={points.map(({ date, total, inTodaysMoney }) => ({
              date,
              label: formatYearMonth(date.slice(0, 7), { locale: formatLocale, style: "short" }),
              fullDate: formatIsoDate(date, { locale: formatLocale, dateStyle: "medium" }),
              height: total.toNumber(),
              formatted: money(total),
              note: undefined,
              detail:
                inTodaysMoney === undefined || isPrivate
                  ? undefined
                  : `${money(inTodaysMoney)} ${t("inTodaysMoney")}`,
            }))}
          />
        </Card>
      </section>

      <section className="flex flex-col gap-4">
        <h2 className="font-serif text-insight font-medium">{t("sources")}</h2>
        <Card>
          <dl className="flex flex-col gap-2 text-sm">
            {parts.map(({ label, amount, isChange }) => (
              <div key={label} className="flex items-baseline justify-between gap-4">
                <dt>{label}</dt>
                <dd>
                  <PrivateValue value={money(amount, isChange)} className="font-semibold tabular-nums" />
                </dd>
              </div>
            ))}
          </dl>
        </Card>
      </section>

      <details>
        <summary className="cursor-pointer text-sm font-medium">{t("byDate")}</summary>
        <Card className="mt-4 overflow-x-auto">
          <table className="w-full text-sm">
            <caption className="sr-only">{chartLabel}</caption>
            <thead>
              <tr className="text-right text-overline tracking-[0.06em] text-subtle-foreground uppercase">
                <th scope="col" className="py-1 text-left font-medium">
                  {t("date")}
                </th>
                <th scope="col" className="py-1 pl-3 font-medium">
                  {t("amount")}
                </th>
                {last.inTodaysMoney === undefined ? null : (
                  <th scope="col" className="py-1 pl-3 font-medium">
                    {t("todaysMoney")}
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {rows.map(({ date, total, inTodaysMoney }) => (
                <tr key={date} className="border-t border-border text-right">
                  <td className="py-2 text-left">
                    {formatIsoDate(date, { locale: formatLocale, dateStyle: "medium" })}
                  </td>
                  <td className="py-2 pl-3">
                    <PrivateValue value={money(total)} className="tabular-nums" />
                  </td>
                  {inTodaysMoney === undefined ? null : (
                    <td className="py-2 pl-3">
                      <PrivateValue value={money(inTodaysMoney)} className="tabular-nums" />
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      </details>
    </>
  );
}
