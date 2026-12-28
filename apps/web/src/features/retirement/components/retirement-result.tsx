// SPDX-License-Identifier: AGPL-3.0-only
import {
  createMoney,
  Decimal,
  type CurrencyCode,
  type RetirementSimulation,
  type SimulatedYear,
} from "@tego/core";
import { Card } from "@tego/ui";
import { getLocale, getTranslations } from "next-intl/server";

import { formatDecimal } from "../../../i18n/format-decimal";
import { formatMoney } from "../../../i18n/format-money";
import { FORMAT_LOCALE_BY_LOCALE } from "../../../i18n/routing";
import { PrivateValue } from "../../privacy/private-value";
import { RetirementChart } from "./retirement-chart";

const CASES = ["high", "middle", "low"] as const satisfies readonly (keyof SimulatedYear)[];

type RetirementResultProps = {
  readonly simulation: RetirementSimulation;
  readonly currency: CurrencyCode;
  readonly retirementYear: number;
  readonly lastYear: number;
};

const yearOf = (date: string) => date.slice(0, 4);

/** How often the money lasts, and how much there would be each year in a bad, a middle and a good case. */
export async function RetirementResult(props: RetirementResultProps) {
  const { simulation, currency, retirementYear, lastYear } = props;
  const { years, runs, lastingRuns, typicalEnd } = simulation;
  const t = await getTranslations("retirementPlan");
  const tPrivacy = await getTranslations("shell.privacy");
  const locale = FORMAT_LOCALE_BY_LOCALE[await getLocale()];
  const money = (amount: Decimal) => formatMoney(createMoney(amount, currency), { locale });
  const count = (value: number) => formatDecimal(new Decimal(value), { locale });
  // Each point is what's left a whole number of years from today, named after the year that's starting or running.
  const firstYear = years[0] === undefined ? "" : yearOf(years[0].date);
  const isAhead = retirementYear > Number(firstYear);
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h2 className="text-sm text-muted-foreground">{t("result", { year: String(lastYear) })}</h2>
        <p className="font-serif text-page-title font-bold text-balance">
          {t("lasts", { count: count(lastingRuns), runs: count(runs) })}
        </p>
        {typicalEnd === undefined ? null : (
          <p className="text-sm text-muted-foreground">{t("runsOut", { year: yearOf(typicalEnd) })}</p>
        )}
      </div>
      <Card className="flex flex-col gap-4">
        <RetirementChart
          label={t("chart")}
          hiddenAmount={tPrivacy("hidden")}
          points={years.map((entry) => ({
            year: yearOf(entry.date),
            range: [entry.low.toNumber(), entry.high.toNumber()],
            middle: entry.middle.toNumber(),
            cases: CASES.map((name) => ({ label: t(`cases.${name}`), formatted: money(entry[name]) })),
          }))}
          retirement={isAhead ? { year: String(retirementYear), label: t("stopWorking") } : undefined}
        />
        <ul className="flex flex-wrap gap-x-6 gap-y-2 text-meta text-muted-foreground">
          <li className="flex items-center gap-2">
            <span aria-hidden="true" className="h-0.5 w-5 bg-foreground" />
            {t("legend.middle")}
          </li>
          <li className="flex items-center gap-2">
            <span aria-hidden="true" className="h-3 w-5 rounded-sm bg-foreground/12" />
            {t("legend.range")}
          </li>
        </ul>
      </Card>
      <details>
        <summary className="cursor-pointer text-sm font-medium">{t("byYear")}</summary>
        <Card className="mt-4 overflow-x-auto">
          <table className="w-full text-sm">
            <caption className="sr-only">{t("chart")}</caption>
            <thead>
              <tr className="text-right text-overline tracking-[0.06em] text-subtle-foreground uppercase">
                <th scope="col" className="py-1 text-left font-medium">
                  {t("year")}
                </th>
                {CASES.toReversed().map((name) => (
                  <th key={name} scope="col" className="py-1 pl-3 font-medium">
                    {t(`cases.${name}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {years.map((entry) => (
                <tr key={entry.date} className="border-t border-border text-right">
                  <th scope="row" className="py-2 text-left font-normal">
                    {yearOf(entry.date)}
                  </th>
                  {CASES.toReversed().map((name) => (
                    <td key={name} className="py-2 pl-3">
                      <PrivateValue value={money(entry[name])} className="whitespace-nowrap tabular-nums" />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      </details>
    </div>
  );
}
