// SPDX-License-Identifier: AGPL-3.0-only
"use client";

import { Button, Input } from "@tego/ui";
import { useLocale, useTranslations } from "next-intl";
import { useActionState } from "react";

import { FormError } from "../../../components/forms/form-error";
import { setUnitsAction } from "../actions";

type SetUnitsFormProps = {
  readonly positionId: string;
  readonly today: string;
  readonly since: string | undefined;
};

const labelClass = "flex flex-col gap-1.5 text-sm font-medium";

/** Says how many units there are now, for someone who doesn't record each purchase and sale. */
export function SetUnitsForm({ positionId, today, since }: SetUnitsFormProps) {
  const t = useTranslations("investments");
  const tForms = useTranslations("forms");
  const locale = useLocale();
  const [state, action, isPending] = useActionState(setUnitsAction, null);
  return (
    <form action={action} className="grid items-end gap-4 sm:grid-cols-3">
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="positionId" value={positionId} />
      <p className="text-meta text-muted-foreground sm:col-span-3">{t("setUnitsHint")}</p>
      <label className={labelClass}>
        {t("unitsNow")}
        <Input name="quantity" required inputMode="decimal" />
      </label>
      <label className={labelClass}>
        {t("costNow")}
        <Input name="cost" inputMode="decimal" />
      </label>
      <label className={labelClass}>
        {t("unitsDate")}
        <Input name="date" type="date" required defaultValue={today} min={since} max={today} />
      </label>
      <FormError state={state} className="sm:col-span-3" />
      <Button type="submit" variant="outline" disabled={isPending} className="sm:justify-self-start">
        {isPending ? tForms("saving") : t("saveUnits")}
      </Button>
    </form>
  );
}
