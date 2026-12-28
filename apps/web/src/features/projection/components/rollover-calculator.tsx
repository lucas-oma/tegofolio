// SPDX-License-Identifier: AGPL-3.0-only
"use client";

import { createRate, Decimal, simulateRollovers, type CurrencyCode, type RolloverSources } from "@tego/core";
import { Card, SegmentedControl } from "@tego/ui";
import { useLocale, useTranslations } from "next-intl";
import { useMemo, useState } from "react";

import { formatDecimal } from "../../../i18n/format-decimal";
import { FORMAT_LOCALE_BY_LOCALE } from "../../../i18n/routing";
import { DEFAULT_TERM_MONTHS, parsePercent, parseTermMonths } from "../projection-assumptions";
import { readScheduledMonths, type ScheduledMonthData } from "../projection-data";
import { AssumptionInput } from "./assumption-input";
import { ProjectionResult } from "./projection-result";

const DEFAULT_YEARS = 5;
const SOURCE_PARTS = [
  "today",
  "contractedInterest",
  "rolloverInterest",
] as const satisfies readonly (keyof RolloverSources)[];

type Draft = { readonly rate: string; readonly inflation: string };
const EMPTY_DRAFT: Draft = { rate: "", inflation: "" };

export type RolloverCurrency = {
  readonly currency: CurrencyCode;
  readonly months: readonly ScheduledMonthData[];
  /** Facts next to what's assumed, already written out. */
  readonly rateFact: string | undefined;
  readonly inflationFact: string | undefined;
};

type RolloverCalculatorProps = {
  readonly currencies: readonly [RolloverCurrency, ...RolloverCurrency[]];
  readonly years: readonly number[];
};

/** Renews deposits again and again at the rate typed. Everything typed stays in this component's memory. */
export function RolloverCalculator({ currencies, years }: RolloverCalculatorProps) {
  const t = useTranslations("rollovers");
  const tProjection = useTranslations("projection");
  const formatLocale = FORMAT_LOCALE_BY_LOCALE[useLocale()];
  const [horizon, setHorizon] = useState(DEFAULT_YEARS);
  const [reinvestsInterest, setReinvestsInterest] = useState(true);
  const [term, setTerm] = useState(String(DEFAULT_TERM_MONTHS));
  const [chosen, setChosen] = useState<string>(currencies[0].currency);
  // Each currency has its own rate and inflation.
  const [drafts, setDrafts] = useState<Readonly<Record<string, Draft>>>({});
  const selected = currencies.find(({ currency }) => currency === chosen) ?? currencies[0];
  const { currency, rateFact, inflationFact } = selected;
  const draft = drafts[currency] ?? EMPTY_DRAFT;

  const months = useMemo(() => readScheduledMonths(selected.months), [selected]);
  const typedRate = parsePercent(draft.rate, formatLocale);
  const isRateInvalid = typedRate === "invalid" || typedRate?.isNegative() === true;
  const inflation = parsePercent(draft.inflation, formatLocale);
  const typedTerm = parseTermMonths(term);
  const termMonths = typedTerm === "invalid" ? DEFAULT_TERM_MONTHS : typedTerm;
  const { points, sources } = simulateRollovers({
    months: months.slice(0, horizon * 12 + 1),
    rate: isRateInvalid || typedRate === undefined ? createRate("0") : typedRate,
    termMonths,
    reinvestsInterest,
    inflation: inflation === "invalid" ? undefined : inflation,
  });

  const field = (
    name: keyof Draft,
    label: string,
    hints: readonly (string | undefined)[],
    isInvalid: boolean,
  ) => (
    <AssumptionInput
      label={label}
      hints={hints.filter((hint) => hint !== undefined)}
      value={draft[name]}
      error={
        isInvalid
          ? tProjection("invalidPercent", {
              example: formatDecimal(new Decimal("4.5"), { locale: formatLocale }),
            })
          : undefined
      }
      onChange={(value) => {
        setDrafts((current) => ({
          ...current,
          [currency]: { ...(current[currency] ?? EMPTY_DRAFT), [name]: value },
        }));
      }}
    />
  );

  return (
    <div className="flex flex-col gap-10">
      <section className="flex flex-col gap-4">
        <h2 className="font-serif text-insight font-medium">{tProjection("assumptions")}</h2>
        {currencies.length === 1 ? null : (
          <SegmentedControl
            label={t("currency")}
            options={currencies.map((option) => ({ value: option.currency, label: option.currency }))}
            value={currency}
            onValueChange={setChosen}
            className="max-w-full self-start overflow-x-auto"
          />
        )}
        <SegmentedControl
          label={tProjection("horizon")}
          options={years.map((count) => ({
            value: String(count),
            label: tProjection("years", { count }),
          }))}
          value={String(horizon)}
          onValueChange={(value) => {
            setHorizon(Number(value));
          }}
          className="max-w-full self-start overflow-x-auto"
        />
        <SegmentedControl
          label={t("interest")}
          options={[
            { value: "reinvest", label: t("reinvest") },
            { value: "collect", label: t("collect") },
          ]}
          value={reinvestsInterest ? "reinvest" : "collect"}
          onValueChange={(value) => {
            setReinvestsInterest(value === "reinvest");
          }}
          className="max-w-full self-start overflow-x-auto"
        />
        <Card className="grid gap-5 sm:grid-cols-2">
          {field("rate", t("rate", { currency }), [t("rateHint"), rateFact], isRateInvalid)}
          <AssumptionInput
            label={t("term")}
            hints={[t("termHint")]}
            value={term}
            error={typedTerm === "invalid" ? t("invalidTerm") : undefined}
            onChange={setTerm}
          />
          {field(
            "inflation",
            tProjection("inflation"),
            [tProjection("inflationHint"), inflationFact],
            inflation === "invalid",
          )}
        </Card>
        <p className="text-meta text-muted-foreground">{t("emptyFields")}</p>
      </section>

      <ProjectionResult
        currency={currency}
        points={points}
        chartLabel={t("chart")}
        parts={SOURCE_PARTS.map((part) => ({
          label: t(`sourceParts.${part}`),
          amount: sources[part],
          isChange: part !== "today",
        }))}
      />

      <ul className="flex list-disc flex-col gap-1 pl-5 text-meta text-muted-foreground">
        <li>{t("notes.maturity")}</li>
        <li>{t("notes.term", { count: termMonths })}</li>
        <li>{t(reinvestsInterest ? "notes.reinvest" : "notes.collect")}</li>
        <li>{tProjection("notes.taxes")}</li>
      </ul>
    </div>
  );
}
