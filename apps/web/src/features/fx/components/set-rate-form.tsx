// SPDX-License-Identifier: AGPL-3.0-only
"use client";

import { Button, Input } from "@tego/ui";
import { useLocale, useTranslations } from "next-intl";
import { useActionState } from "react";

import { setManualRateAction } from "../actions";

type SetRateFormProps = {
  /** The foreign currency (e.g. USD). */
  readonly currency: string;
  /** The household's base currency (e.g. PYG). */
  readonly baseCurrency: string;
  readonly today: string;
};

/** Inline form: "1 USD in PYG = …" for a date; saved as the household's manual rate. */
export function SetRateForm({ currency, baseCurrency, today }: SetRateFormProps) {
  const t = useTranslations();
  const locale = useLocale();
  const [state, formAction, isPending] = useActionState(setManualRateAction, null);
  return (
    <form action={formAction} className="flex flex-wrap items-end gap-3">
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="base" value={currency} />
      <input type="hidden" name="quote" value={baseCurrency} />
      <label className="flex flex-col gap-1.5 text-sm font-medium">
        {t("netWorth.setRate.label", { currency, base: baseCurrency })}
        <Input name="rate" required inputMode="decimal" className="w-40" />
      </label>
      <label className="flex flex-col gap-1.5 text-sm font-medium">
        {t("netWorth.setRate.date")}
        <Input name="rateDate" type="date" required defaultValue={today} max={today} className="w-44" />
      </label>
      <Button type="submit" size="small" disabled={isPending}>
        {isPending ? t("forms.saving") : t("netWorth.setRate.submit")}
      </Button>
      {state?.ok === false ? (
        <p role="alert" className="w-full text-sm text-loss-foreground">
          {t(`errors.${state.code}`)}
        </p>
      ) : null}
    </form>
  );
}
