// SPDX-License-Identifier: AGPL-3.0-only
"use client";

import { createMoney, Decimal, projectNetWorth, type ProjectionSources } from "@tego/core";
import { Card, SegmentedControl } from "@tego/ui";
import { useLocale, useTranslations } from "next-intl";
import { useMemo, useState } from "react";

import { formatDecimal } from "../../../i18n/format-decimal";
import { formatMoney } from "../../../i18n/format-money";
import { FORMAT_LOCALE_BY_LOCALE } from "../../../i18n/routing";
import { usePrivacy } from "../../privacy/privacy-provider";
import { parseAssumptions, type AssumptionDraft, type AssumptionField } from "../projection-assumptions";
import { readScheduledMonths, type ProjectionData } from "../projection-data";
import { AssumptionInput } from "./assumption-input";
import { ProjectionResult } from "./projection-result";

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
  const months = useMemo(() => readScheduledMonths(data.months), [data]);
  const { assumptions, invalid } = parseAssumptions(draft, { currency, formatLocale });
  const { points, sources } = projectNetWorth({
    start,
    months: months.slice(0, horizon * 12 + 1),
    assumptions,
  });
  const shownAmount = (amount: Decimal) =>
    isPrivate ? tPrivacy("hidden") : formatMoney(createMoney(amount, currency), { locale: formatLocale });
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

      <ProjectionResult
        currency={currency}
        points={points}
        chartLabel={t("chart")}
        parts={SOURCE_PARTS.filter((part) => part === "today" || !sources[part].isZero()).map((part) => ({
          label: t(`sourceParts.${part}`),
          amount: sources[part],
          isChange: part !== "today",
        }))}
      />

      <ul className="flex list-disc flex-col gap-1 pl-5 text-meta text-muted-foreground">
        {(["deposits", "fixed", "rates", "taxes"] as const).map((note) => (
          <li key={note}>{t(`notes.${note}`)}</li>
        ))}
      </ul>
    </div>
  );
}
