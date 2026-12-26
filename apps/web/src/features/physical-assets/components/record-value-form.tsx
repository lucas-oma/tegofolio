// SPDX-License-Identifier: AGPL-3.0-only
"use client";

import { Button, Input } from "@tego/ui";
import { useLocale, useTranslations } from "next-intl";
import { useActionState } from "react";

import { recordAssetValueAction } from "../actions";

const labelClass = "flex flex-col gap-1.5 text-sm font-medium";

/** Records what an asset is worth now; earlier values stay in the history. */
export function RecordValueForm({ assetId, today }: { readonly assetId: string; readonly today: string }) {
  const t = useTranslations("assets");
  const tErrors = useTranslations("errors");
  const tForms = useTranslations("forms");
  const locale = useLocale();
  const [state, action, isPending] = useActionState(recordAssetValueAction, null);
  return (
    <form action={action} className="grid items-end gap-4 sm:grid-cols-3">
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="assetId" value={assetId} />
      <label className={labelClass}>
        {t("newValue")}
        <Input name="value" required inputMode="decimal" />
      </label>
      <label className={labelClass}>
        {t("date")}
        <Input name="asOfDate" type="date" required defaultValue={today} max={today} />
      </label>
      <Button type="submit" variant="outline" disabled={isPending}>
        {isPending ? tForms("saving") : t("update")}
      </Button>
      {state?.ok === false ? (
        <p
          role="alert"
          className="rounded-md bg-loss-soft px-3 py-2 text-sm text-loss-foreground sm:col-span-3"
        >
          {tErrors(state.code)}
        </p>
      ) : null}
    </form>
  );
}
