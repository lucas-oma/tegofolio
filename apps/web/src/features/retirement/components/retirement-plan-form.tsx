// SPDX-License-Identifier: AGPL-3.0-only
"use client";

import { createRate } from "@tego/core";
import { Button, Input } from "@tego/ui";
import { useLocale, useTranslations } from "next-intl";
import { startTransition, useActionState, useState, type SubmitEvent } from "react";

import { formatPercent } from "../../../i18n/format-percent";
import { FORMAT_LOCALE_BY_LOCALE } from "../../../i18n/routing";
import { parsePercent } from "../../projection/projection-assumptions";
import { deleteRetirementPlanAction, saveRetirementPlanAction } from "../actions";

const labelClass = "flex flex-col gap-1.5 text-sm font-medium";
const hintClass = "text-meta font-normal text-muted-foreground";

const TEXT_FIELDS = [
  "retirementYear",
  "lastYear",
  "yearlySpending",
  "yearlyIncome",
  "monthlySaving",
  "annualReturn",
  "annualVolatility",
  "inflation",
] as const;
type TextField = (typeof TEXT_FIELDS)[number];
const REQUIRED: ReadonlySet<TextField> = new Set(["retirementYear", "lastYear", "yearlySpending"]);

type RetirementPlanFormProps = {
  /** What it starts with, already written in the person's language. */
  readonly initial: Readonly<Record<TextField, string>>;
  readonly currency: string;
  /** Official inflation of the last year, already written out. */
  readonly inflationFact: string | undefined;
};

/** The household's retirement plan (ADR-0041 §5). */
export function RetirementPlanForm({ initial, currency, inflationFact }: RetirementPlanFormProps) {
  const t = useTranslations("retirementPlan");
  const tErrors = useTranslations("errors");
  const tForms = useTranslations("forms");
  const locale = useLocale();
  const [state, action, isPending] = useActionState(saveRetirementPlanAction, null);
  const [rates, setRates] = useState({
    annualReturn: initial.annualReturn,
    annualVolatility: initial.annualVolatility,
  });
  // Sent by hand so that an error doesn't clear the form.
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    startTransition(() => {
      action(formData);
    });
  };

  const formatLocale = FORMAT_LOCALE_BY_LOCALE[locale];
  const describeVolatility = () => {
    const [average, deviation] = [rates.annualReturn, rates.annualVolatility].map((typed) =>
      parsePercent(typed, formatLocale),
    );
    if (average === "invalid" || deviation === undefined || deviation === "invalid") return undefined;
    if (deviation.lessThanOrEqualTo(0)) return undefined;
    const percent = (value: typeof deviation) =>
      formatPercent(value, { locale: formatLocale, maximumFractionDigits: 1 });
    const center = average ?? createRate("0");
    return t("volatilityExample", {
      low: percent(createRate(center.minus(deviation))),
      high: percent(createRate(center.plus(deviation))),
    });
  };
  const hints: Readonly<Record<TextField, readonly (string | undefined)[]>> = {
    retirementYear: [t("hints.retirementYear")],
    lastYear: [t("hints.lastYear")],
    yearlySpending: [t("hints.yearlySpending")],
    yearlyIncome: [t("hints.yearlyIncome")],
    monthlySaving: [t("hints.monthlySaving")],
    annualReturn: [t("hints.annualReturn")],
    annualVolatility: [t("hints.annualVolatility"), describeVolatility()],
    inflation: [t("hints.inflation"), inflationFact],
  };

  return (
    <form action={action} onSubmit={submit} className="grid gap-5 sm:grid-cols-2">
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="currency" value={currency} />
      {TEXT_FIELDS.map((name) => (
        <label key={name} className={labelClass}>
          {t(`fields.${name}`, { currency })}
          <Input
            name={name}
            inputMode={name.endsWith("Year") ? "numeric" : undefined}
            required={REQUIRED.has(name)}
            defaultValue={initial[name]}
            autoComplete="off"
            onChange={
              name === "annualReturn" || name === "annualVolatility"
                ? (event) => {
                    const { value } = event.target;
                    setRates((current) => ({ ...current, [name]: value }));
                  }
                : undefined
            }
          />
          {hints[name].map((hint) =>
            hint === undefined ? null : (
              <small key={hint} className={hintClass}>
                {hint}
              </small>
            ),
          )}
        </label>
      ))}
      <p className="text-meta text-muted-foreground sm:col-span-2">{t("saved")}</p>
      {state?.ok === false ? (
        <p
          role="alert"
          className="rounded-md bg-loss-soft px-3 py-2 text-sm text-loss-foreground sm:col-span-2"
        >
          {state.code === "invalid_request" ? t("invalid") : tErrors(state.code)}
        </p>
      ) : null}
      <Button type="submit" disabled={isPending} className="sm:justify-self-start">
        {isPending ? tForms("saving") : t("submit")}
      </Button>
    </form>
  );
}

/** Deletes the plan, after saying what that means. */
export function DeleteRetirementPlanForm() {
  const t = useTranslations("retirementPlan");
  const tErrors = useTranslations("errors");
  const [state, action, isPending] = useActionState(deleteRetirementPlanAction, null);
  return (
    <details>
      <summary className="cursor-pointer text-sm font-medium text-brand-foreground">{t("delete")}</summary>
      <form action={action} className="mt-3 flex flex-col items-start gap-3">
        <p className="text-sm text-muted-foreground">{t("deleteHint")}</p>
        <Button type="submit" variant="outline" size="small" disabled={isPending}>
          {t("deleteSubmit")}
        </Button>
        {state?.ok === false ? (
          <p role="alert" className="text-sm text-loss-foreground">
            {tErrors(state.code)}
          </p>
        ) : null}
      </form>
    </details>
  );
}
