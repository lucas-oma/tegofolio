// SPDX-License-Identifier: AGPL-3.0-only
"use client";

import {
  calculateRetirementTarget,
  createMoney,
  Decimal,
  planRetirement,
  type ProjectionSources,
} from "@tego/core";
import { Card } from "@tego/ui";
import { useLocale, useTranslations } from "next-intl";
import { useMemo, useState } from "react";

import { formatDecimal } from "../../../i18n/format-decimal";
import { formatIsoDate } from "../../../i18n/format-iso-date";
import { formatMoney } from "../../../i18n/format-money";
import { formatPercent } from "../../../i18n/format-percent";
import { parseAmount } from "../../../i18n/parse-amount";
import { FORMAT_LOCALE_BY_LOCALE } from "../../../i18n/routing";
import { usePrivacy } from "../../privacy/privacy-provider";
import { PrivateValue } from "../../privacy/private-value";
import { parseAssumptions, parsePercent } from "../projection-assumptions";
import { readScheduledMonths, RETIREMENT_YEARS, type ProjectionData } from "../projection-data";
import { AssumptionInput } from "./assumption-input";
import { ProjectionResult } from "./projection-result";

const SOURCE_PARTS = [
  "today",
  "savings",
  "depositInterest",
  "growth",
] as const satisfies readonly (keyof ProjectionSources)[];

const EMPTY_DRAFT = {
  yearlySpending: "",
  yearlyIncome: "",
  withdrawalRate: "",
  annualReturn: "",
  monthlySaving: "",
  propertyChange: "",
  inflation: "",
};
type Field = Exclude<keyof typeof EMPTY_DRAFT, "propertyChange">;

type RetirementCalculatorProps = {
  readonly data: ProjectionData;
  /** Official inflation of the last year, already written out. */
  readonly inflationFact: string | undefined;
};

/** Works out when there's enough to stop working. Everything typed stays in this component's memory. */
export function RetirementCalculator({ data, inflationFact }: RetirementCalculatorProps) {
  const t = useTranslations("retirement");
  const tProjection = useTranslations("projection");
  const tPrivacy = useTranslations("shell.privacy");
  const { isPrivate } = usePrivacy();
  const formatLocale = FORMAT_LOCALE_BY_LOCALE[useLocale()];
  const { currency } = data;
  const [draft, setDraft] = useState(EMPTY_DRAFT);
  const start = useMemo(
    () => ({ growing: new Decimal(data.growing), fixed: new Decimal(data.fixed) }),
    [data],
  );
  const months = useMemo(() => readScheduledMonths(data.months), [data]);

  const { assumptions, invalid } = parseAssumptions(draft, { currency, formatLocale });
  const spending = parseAmount(draft.yearlySpending, currency, formatLocale);
  const income = parseAmount(draft.yearlyIncome, currency, formatLocale);
  const typedRate = parsePercent(draft.withdrawalRate, formatLocale);
  const withdrawalRate =
    typedRate === undefined || typedRate === "invalid" || typedRate.lessThanOrEqualTo(0)
      ? undefined
      : typedRate;
  const invalidFields = new Set<string>([
    ...invalid,
    ...(spending === "invalid" ? ["yearlySpending"] : []),
    ...(income === "invalid" ? ["yearlyIncome"] : []),
    ...(typedRate !== undefined && withdrawalRate === undefined ? ["withdrawalRate"] : []),
  ]);

  const target =
    spending === undefined || spending === "invalid" || withdrawalRate === undefined
      ? undefined
      : calculateRetirementTarget({
          yearlySpending: spending.amount,
          yearlyIncome: income === undefined || income === "invalid" ? new Decimal(0) : income.amount,
          withdrawalRate,
        });
  const plan = target === undefined ? undefined : planRetirement({ start, months, assumptions, target });
  const today = start.growing.plus(start.fixed).plus(months[0]?.held ?? 0);

  const money = (amount: Decimal) => formatMoney(createMoney(amount, currency), { locale: formatLocale });
  const field = (name: Field, label: string, hints: readonly string[]) => {
    const isAmount = name === "yearlySpending" || name === "yearlyIncome" || name === "monthlySaving";
    return (
      <AssumptionInput
        label={label}
        hints={hints}
        value={draft[name]}
        error={
          !invalidFields.has(name)
            ? undefined
            : isAmount
              ? tProjection("invalidAmount", {
                  example: formatDecimal(new Decimal(1000), { locale: formatLocale }),
                })
              : tProjection("invalidPercent", {
                  example: formatDecimal(new Decimal("4.5"), { locale: formatLocale }),
                })
        }
        onChange={(value) => {
          setDraft((current) => ({ ...current, [name]: value }));
        }}
      />
    );
  };
  const describeResult = () => {
    if (plan === undefined) return null;
    const { reached } = plan;
    if (reached === undefined) return t("notReached", { count: RETIREMENT_YEARS });
    if (reached.monthsAhead === 0) return t("alreadyReached");
    return t("reachedOn", {
      date: formatIsoDate(reached.point.date, { locale: formatLocale, dateStyle: "long" }),
      years: Math.floor(reached.monthsAhead / 12),
      months: reached.monthsAhead % 12,
    });
  };

  return (
    <div className="flex flex-col gap-10">
      <section className="flex flex-col gap-4">
        <h2 className="font-serif text-insight font-medium">{t("need")}</h2>
        <Card className="grid gap-5 sm:grid-cols-2">
          {field("yearlySpending", t("spending", { currency }), [
            t("spendingHint"),
            ...(spending === undefined || spending === "invalid"
              ? []
              : [t("perMonth", { amount: money(spending.amount.dividedBy(12)) })]),
          ])}
          {field("yearlyIncome", t("income", { currency }), [t("incomeHint")])}
          {field("withdrawalRate", t("withdrawalRate"), [
            t("withdrawalRateHint"),
            ...(withdrawalRate === undefined
              ? []
              : [
                  t("timesSpending", {
                    rate: formatPercent(withdrawalRate, { locale: formatLocale }),
                    times: formatDecimal(new Decimal(1).dividedBy(withdrawalRate), {
                      locale: formatLocale,
                      maximumFractionDigits: 1,
                    }),
                  }),
                ]),
          ])}
        </Card>
        <h2 className="mt-4 font-serif text-insight font-medium">{tProjection("assumptions")}</h2>
        <Card className="grid gap-5 sm:grid-cols-2">
          {field("annualReturn", tProjection("return"), [
            t("returnHint", { amount: isPrivate ? tPrivacy("hidden") : money(start.growing) }),
          ])}
          {field("monthlySaving", tProjection("saving", { currency }), [t("savingHint")])}
          {field("inflation", tProjection("inflation"), [
            t("inflationHint"),
            ...(inflationFact === undefined ? [] : [inflationFact]),
          ])}
        </Card>
        <p className="text-meta text-muted-foreground">{t("emptyFields")}</p>
      </section>

      {target === undefined || plan === undefined ? (
        <Card className="bg-brand-soft shadow-none">
          <p>{t("missing")}</p>
        </Card>
      ) : (
        <>
          <section className="flex flex-col gap-4" aria-live="polite">
            <div className="flex flex-col gap-1">
              <h2 className="text-sm text-muted-foreground">{t("target")}</h2>
              <PrivateValue value={money(target)} className="text-balance tabular-nums" />
              <p className="text-sm text-muted-foreground">
                {t("targetHint")}{" "}
                <PrivateValue
                  value={t("have", { amount: money(today) })}
                  className="text-foreground tabular-nums"
                />
              </p>
            </div>
            <Card className="bg-brand-soft shadow-none">
              <p className="font-semibold">{describeResult()}</p>
            </Card>
          </section>
          {plan.reached?.monthsAhead === 0 ? null : (
            <ProjectionResult
              currency={currency}
              points={plan.projection.points}
              chartLabel={t("chart")}
              parts={SOURCE_PARTS.filter(
                (part) => part === "today" || !plan.projection.sources[part].isZero(),
              ).map((part) => ({
                label: tProjection(`sourceParts.${part}`),
                amount: plan.projection.sources[part],
                isChange: part !== "today",
              }))}
            />
          )}
        </>
      )}

      <ul className="flex list-disc flex-col gap-1 pl-5 text-meta text-muted-foreground">
        <li>{t("notes.lasting")}</li>
        <li>{t("notes.property")}</li>
        <li>{tProjection("notes.deposits")}</li>
        <li>{tProjection("notes.rates")}</li>
        <li>{t("notes.taxes")}</li>
      </ul>
    </div>
  );
}
