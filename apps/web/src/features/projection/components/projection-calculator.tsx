// SPDX-License-Identifier: AGPL-3.0-only
"use client";

import { createMoney, Decimal, projectNetWorth, type ProjectionSources } from "@tego/core";
import { Card, Input, SegmentedControl } from "@tego/ui";
import { useLocale, useTranslations } from "next-intl";
import { useId, useMemo, useState } from "react";

import { formatDecimal } from "../../../i18n/format-decimal";
import { formatIsoDate } from "../../../i18n/format-iso-date";
import { formatMoney } from "../../../i18n/format-money";
import { formatYearMonth } from "../../../i18n/format-year-month";
import { FORMAT_LOCALE_BY_LOCALE } from "../../../i18n/routing";
import { NetWorthChart } from "../../net-worth/components/net-worth-chart";
import { usePrivacy } from "../../privacy/privacy-provider";
import { PrivateValue } from "../../privacy/private-value";
import { parseAssumptions, type AssumptionDraft, type AssumptionField } from "../projection-assumptions";
import { type ProjectionData } from "../projection-data";

const DEFAULT_YEARS = 10;
const SOURCE_PARTS = [
  "today",
  "savings",
  "depositInterest",
  "growth",
  "property",
] as const satisfies readonly (keyof ProjectionSources)[];

type ProjectionCalculatorProps = {
  readonly data: ProjectionData;
  readonly years: readonly number[];
  /** Official inflation of the last year, already written out. */
  readonly inflationFact: string | undefined;
};

/** Applies what the person assumes to today's money. Everything typed stays in this component's memory. */
export function ProjectionCalculator({ data, years, inflationFact }: ProjectionCalculatorProps) {
  const t = useTranslations("projection");
  const tPrivacy = useTranslations("shell.privacy");
  const { isPrivate } = usePrivacy();
  const formatLocale = FORMAT_LOCALE_BY_LOCALE[useLocale()];
  const { currency } = data;
  const [horizon, setHorizon] = useState(DEFAULT_YEARS);
  const [draft, setDraft] = useState<AssumptionDraft>({
    annualReturn: "",
    monthlySaving: "",
    propertyChange: "",
    inflation: "",
  });

  const start = useMemo(
    () => ({
      growing: new Decimal(data.growing),
      property: new Decimal(data.property),
      fixed: new Decimal(data.fixed),
    }),
    [data],
  );
  const months = useMemo(
    () =>
      data.months.map(({ date, held, received }) => ({
        date,
        held: new Decimal(held),
        received: new Decimal(received),
      })),
    [data],
  );
  const { assumptions, invalid } = parseAssumptions(draft, { currency, formatLocale });
  const { points, sources } = projectNetWorth({
    start,
    months: months.slice(0, horizon * 12 + 1),
    assumptions,
  });
  const last = points.at(-1);
  if (last === undefined) return null;

  const money = (amount: Decimal, isSigned = false) =>
    formatMoney(createMoney(amount, currency), { locale: formatLocale, isSigned });
  const shownAmount = (amount: Decimal) => (isPrivate ? tPrivacy("hidden") : money(amount));
  // Every month of a single year; otherwise one row per year.
  const rows = horizon === 1 ? points : points.filter((_, index) => index % 12 === 0);
  const field = (name: AssumptionField, label: string, hints: readonly string[]) => (
    <AssumptionInput
      label={label}
      hints={hints}
      value={draft[name]}
      error={
        !invalid.has(name)
          ? undefined
          : name === "monthlySaving"
            ? t("invalidAmount", { example: formatDecimal(new Decimal(1000), { locale: formatLocale }) })
            : t("invalidPercent", { example: formatDecimal(new Decimal("4.5"), { locale: formatLocale }) })
      }
      onChange={(value) => {
        setDraft((current) => ({ ...current, [name]: value }));
      }}
    />
  );

  return (
    <div className="flex flex-col gap-10">
      <section className="flex flex-col gap-4">
        <h2 className="font-serif text-insight font-medium">{t("assumptions")}</h2>
        <SegmentedControl
          label={t("horizon")}
          options={years.map((count) => ({ value: String(count), label: t("years", { count }) }))}
          value={String(horizon)}
          onValueChange={(value) => {
            setHorizon(Number(value));
          }}
          className="max-w-full self-start overflow-x-auto"
        />
        <Card className="grid gap-5 sm:grid-cols-2">
          {field("annualReturn", t("return"), [t("returnHint", { amount: shownAmount(start.growing) })])}
          {field("monthlySaving", t("saving", { currency }), [t("savingHint")])}
          {field("inflation", t("inflation"), [
            t("inflationHint"),
            ...(inflationFact === undefined ? [] : [inflationFact]),
          ])}
          {start.property.isZero()
            ? null
            : field("propertyChange", t("property"), [
                t("propertyHint", { amount: shownAmount(start.property) }),
              ])}
        </Card>
        <p className="text-meta text-muted-foreground">{t("emptyIsZero")}</p>
      </section>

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
            label={t("chart")}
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
            {SOURCE_PARTS.filter((part) => part === "today" || !sources[part].isZero()).map((part) => (
              <div key={part} className="flex items-baseline justify-between gap-4">
                <dt>{t(`sourceParts.${part}`)}</dt>
                <dd>
                  <PrivateValue
                    value={money(sources[part], part !== "today")}
                    className="font-semibold tabular-nums"
                  />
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
            <caption className="sr-only">{t("chart")}</caption>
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

      <ul className="flex list-disc flex-col gap-1 pl-5 text-meta text-muted-foreground">
        {(["deposits", "fixed", "rates", "taxes"] as const).map((note) => (
          <li key={note}>{t(`notes.${note}`)}</li>
        ))}
      </ul>
    </div>
  );
}

type AssumptionInputProps = {
  readonly label: string;
  readonly hints: readonly string[];
  readonly value: string;
  readonly error: string | undefined;
  readonly onChange: (value: string) => void;
};

function AssumptionInput({ label, hints, value, error, onChange }: AssumptionInputProps) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      <Input
        id={id}
        value={value}
        autoComplete="off"
        aria-invalid={error !== undefined}
        aria-describedby={`${id}-hint`}
        onChange={(event) => {
          onChange(event.target.value);
        }}
      />
      <div id={`${id}-hint`} className="flex flex-col gap-1 text-meta text-muted-foreground">
        {error === undefined ? null : <p className="text-loss-foreground">{error}</p>}
        {hints.map((hint) => (
          <p key={hint}>{hint}</p>
        ))}
      </div>
    </div>
  );
}
