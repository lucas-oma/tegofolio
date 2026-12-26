// SPDX-License-Identifier: AGPL-3.0-only
"use client";

import { Button, Input } from "@tego/ui";
import { useLocale, useTranslations } from "next-intl";
import { useActionState } from "react";

import { FormError } from "../../../components/forms/form-error";
import { setPriceAction } from "../actions";

const labelClass = "flex flex-col gap-1.5 text-sm font-medium";

/** Records what one unit is worth; earlier prices stay in the history. */
export function SetPriceForm({ positionId, today }: { readonly positionId: string; readonly today: string }) {
  const t = useTranslations("investments");
  const tForms = useTranslations("forms");
  const locale = useLocale();
  const [state, action, isPending] = useActionState(setPriceAction, null);
  return (
    <form action={action} className="grid items-end gap-4 sm:grid-cols-3">
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="positionId" value={positionId} />
      <label className={labelClass}>
        {t("newPrice")}
        <Input name="price" required inputMode="decimal" />
      </label>
      <label className={labelClass}>
        {t("priceDate")}
        <Input name="date" type="date" required defaultValue={today} max={today} />
      </label>
      <Button type="submit" variant="outline" disabled={isPending}>
        {isPending ? tForms("saving") : t("savePrice")}
      </Button>
      <FormError state={state} className="sm:col-span-3" />
    </form>
  );
}
