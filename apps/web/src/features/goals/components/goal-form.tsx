// SPDX-License-Identifier: AGPL-3.0-only
"use client";

import { Button, Input } from "@tego/ui";
import { useLocale, useTranslations } from "next-intl";
import { startTransition, useActionState, type SubmitEvent } from "react";

import { saveGoalAction } from "../actions";
import { MAX_GOAL_NAME_LENGTH } from "../goal-schemas";

const labelClass = "flex flex-col gap-1.5 text-sm font-medium";
const hintClass = "text-meta font-normal text-muted-foreground";

type GoalFormProps = {
  /** What it starts with. Numbers are already written in the person's language. */
  readonly initial: {
    readonly goalId: string | undefined;
    readonly name: string;
    readonly targetAmount: string;
    readonly currency: string;
    readonly targetDate: string;
    readonly annualReturn: string;
  };
  readonly currencies: readonly string[];
  readonly accounts: readonly {
    readonly accountId: string;
    readonly label: string;
    /** What this goal counts of it, and what other goals leave free. */
    readonly percent: string;
    readonly free: string;
  }[];
};

/** Adds or corrects a goal (ADR-0041 §4). */
export function GoalForm({ initial, currencies, accounts }: GoalFormProps) {
  const t = useTranslations("goals");
  const tErrors = useTranslations("errors");
  const tForms = useTranslations("forms");
  const locale = useLocale();
  const [state, action, isPending] = useActionState(saveGoalAction, null);
  // Sent by hand so that an error doesn't clear the form.
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    startTransition(() => {
      action(formData);
    });
  };
  return (
    <form action={action} onSubmit={submit} className="grid gap-5 sm:grid-cols-2">
      <input type="hidden" name="locale" value={locale} />
      {initial.goalId === undefined ? null : <input type="hidden" name="goalId" value={initial.goalId} />}
      <label className={labelClass}>
        {t("name")}
        <Input
          name="name"
          required
          maxLength={MAX_GOAL_NAME_LENGTH}
          defaultValue={initial.name}
          placeholder={t("namePlaceholder")}
          autoComplete="off"
        />
      </label>
      <label className={labelClass}>
        {t("targetDate")}
        <Input name="targetDate" type="date" required defaultValue={initial.targetDate} />
      </label>
      <label className={labelClass}>
        {t("targetAmount")}
        <Input
          name="targetAmount"
          inputMode="decimal"
          required
          defaultValue={initial.targetAmount}
          autoComplete="off"
        />
      </label>
      <label className={labelClass}>
        {t("currency")}
        <select
          name="currency"
          defaultValue={initial.currency}
          className="h-10 w-full rounded-md bg-input px-3 text-base text-foreground"
        >
          {currencies.map((currency) => (
            <option key={currency} value={currency}>
              {currency}
            </option>
          ))}
        </select>
      </label>
      <label className={`${labelClass} sm:col-span-2`}>
        {t("annualReturn")}
        <Input
          name="annualReturn"
          inputMode="decimal"
          defaultValue={initial.annualReturn}
          autoComplete="off"
        />
        <small className={hintClass}>{t("annualReturnHint")}</small>
      </label>
      <fieldset className="flex flex-col gap-4 sm:col-span-2">
        <legend className="mb-1 text-sm font-medium">{t("accounts")}</legend>
        <p className={hintClass}>{accounts.length === 0 ? t("noAccounts") : t("accountsHint")}</p>
        <div className="grid gap-4 sm:grid-cols-2">
          {accounts.map(({ accountId, label, percent, free }) => (
            <label key={accountId} className={labelClass}>
              {t("accountPercent", { account: label })}
              <Input
                name={`percent-${accountId}`}
                inputMode="decimal"
                defaultValue={percent}
                autoComplete="off"
              />
              <small className={hintClass}>{t("free", { percent: free })}</small>
            </label>
          ))}
        </div>
      </fieldset>
      {state?.ok === false ? (
        <p
          role="alert"
          className="rounded-md bg-loss-soft px-3 py-2 text-sm text-loss-foreground sm:col-span-2"
        >
          {tErrors(state.code)}
        </p>
      ) : null}
      <Button type="submit" disabled={isPending} className="sm:justify-self-start">
        {isPending ? tForms("saving") : t("submit")}
      </Button>
    </form>
  );
}
