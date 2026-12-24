// SPDX-License-Identifier: AGPL-3.0-only
"use client";

import { Button, Card, Input } from "@tego/ui";
import { useLocale, useTranslations } from "next-intl";
import { useActionState } from "react";

import { setAlertThresholdsAction } from "../actions";

type AlertThresholdsFormProps = {
  /** Current percentages, formatted; empty when the alert is off. */
  readonly concentrationPercent: string;
  readonly subordinatedPercent: string;
};

/** The shares of net worth above which the household is alerted. */
export function AlertThresholdsForm(props: AlertThresholdsFormProps) {
  const t = useTranslations("alertSettings");
  const tErrors = useTranslations("errors");
  const tForms = useTranslations("forms");
  const locale = useLocale();
  const [state, action, isPending] = useActionState(setAlertThresholdsAction, null);
  const fields = [
    { name: "concentrationPercent", label: t("concentration"), value: props.concentrationPercent },
    { name: "subordinatedPercent", label: t("subordinated"), value: props.subordinatedPercent },
  ];
  return (
    <Card>
      <form action={action} className="grid gap-4 sm:grid-cols-2">
        <input type="hidden" name="locale" value={locale} />
        <p className="text-meta text-muted-foreground sm:col-span-2">{t("hint")}</p>
        {fields.map(({ name, label, value }) => (
          <label key={name} className="flex flex-col gap-1.5 text-sm font-medium">
            {label}
            <Input key={value} name={name} inputMode="decimal" defaultValue={value} />
          </label>
        ))}
        {state?.ok === false ? (
          <p
            role="alert"
            className="rounded-md bg-loss-soft px-3 py-2 text-sm text-loss-foreground sm:col-span-2"
          >
            {tErrors(state.code)}
          </p>
        ) : null}
        <Button type="submit" variant="outline" disabled={isPending} className="justify-self-start">
          {isPending ? tForms("saving") : t("submit")}
        </Button>
        <p role="status" className="self-center text-meta text-muted-foreground empty:hidden">
          {state?.ok === true && !isPending ? t("saved") : null}
        </p>
      </form>
    </Card>
  );
}
