// SPDX-License-Identifier: AGPL-3.0-only
"use client";

import { PAYOUT_DEBT_TREATMENTS } from "@tego/core";
import { Button, Input } from "@tego/ui";
import { useLocale, useTranslations } from "next-intl";
import { useActionState } from "react";

import { addPayoutStageAction } from "../actions";

const labelClass = "flex flex-col gap-1.5 text-sm font-medium";
const selectClass = "h-10 w-full rounded-md bg-input px-3 text-base text-foreground";

type PayoutStageFormProps = {
  readonly institutionId: string;
  readonly currency: string;
  readonly today: string;
};

/** Adds a stage of the authority's payments that the household read about. */
export function PayoutStageForm({ institutionId, currency, today }: PayoutStageFormProps) {
  const t = useTranslations("settlement.stages");
  const tErrors = useTranslations("errors");
  const tForms = useTranslations("forms");
  const locale = useLocale();
  const [state, action, isPending] = useActionState(addPayoutStageAction, null);
  return (
    <form action={action} className="mt-3 grid gap-4 sm:grid-cols-2">
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="institutionId" value={institutionId} />
      <input type="hidden" name="currency" value={currency} />
      <label className={labelClass}>
        {t("date")}
        <Input name="payableOn" type="date" required defaultValue={today} />
      </label>
      <label className={labelClass}>
        {t("ceiling", { currency })}
        <Input name="cumulativeCeiling" inputMode="decimal" required />
        <small className="text-meta font-normal text-muted-foreground">{t("ceilingHint")}</small>
      </label>
      <label className={labelClass}>
        {t("maximum", { currency })}
        <Input name="maximumBalance" inputMode="decimal" />
        <small className="text-meta font-normal text-muted-foreground">{t("maximumHint")}</small>
      </label>
      <label className={labelClass}>
        {t("debts")}
        <select name="debtTreatment" className={selectClass}>
          {PAYOUT_DEBT_TREATMENTS.map((treatment) => (
            <option key={treatment} value={treatment}>
              {t(`debtTreatments.${treatment}`)}
            </option>
          ))}
        </select>
      </label>
      <label className={`${labelClass} sm:col-span-2`}>
        {t("note")}
        <Input name="note" maxLength={500} />
      </label>
      {state?.ok === false ? (
        <p
          role="alert"
          className="rounded-md bg-loss-soft px-3 py-2 text-sm text-loss-foreground sm:col-span-2"
        >
          {tErrors(state.code)}
        </p>
      ) : null}
      <Button type="submit" size="small" disabled={isPending} className="sm:justify-self-start">
        {isPending ? tForms("saving") : t("submit")}
      </Button>
    </form>
  );
}
