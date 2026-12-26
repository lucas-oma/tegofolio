// SPDX-License-Identifier: AGPL-3.0-only
"use client";

import { Button, Card, Input } from "@tego/ui";
import { useLocale, useTranslations } from "next-intl";
import { useActionState, useEffect } from "react";

import { useRouter } from "../../../i18n/navigation";
import { addPhysicalAssetAction } from "../actions";

type AddAssetFormProps = {
  readonly types: readonly { readonly value: string; readonly label: string }[];
  readonly currencies: readonly string[];
  readonly today: string;
};

const labelClass = "flex flex-col gap-1.5 text-sm font-medium";
const selectClass = "h-10 w-full rounded-md bg-input px-3 text-base text-foreground";

/** Adds a house, a car, a watch… with what it's worth on a date. */
export function AddAssetForm({ types, currencies, today }: AddAssetFormProps) {
  const t = useTranslations("assets");
  const tErrors = useTranslations("errors");
  const tForms = useTranslations("forms");
  const locale = useLocale();
  const router = useRouter();
  const [state, action, isPending] = useActionState(addPhysicalAssetAction, null);

  useEffect(() => {
    if (state?.ok === true && state.assetId !== undefined) router.push(`/assets/${state.assetId}`);
  }, [state, router]);

  return (
    <Card className="mx-auto w-full max-w-lg">
      <form action={action} className="flex flex-col gap-5">
        <input type="hidden" name="locale" value={locale} />
        <div className="flex flex-col gap-1">
          <h1 className="font-serif text-page-title font-bold">{t("newTitle")}</h1>
          <p className="text-muted-foreground">{t("intro")}</p>
        </div>
        <label className={labelClass}>
          {t("type")}
          <select name="instrumentType" required className={selectClass}>
            {types.map(({ value, label }) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className={labelClass}>
          {t("name")}
          <Input name="name" required maxLength={120} placeholder={t("namePlaceholder")} />
        </label>
        <label className={labelClass}>
          {t("currency")}
          <select name="currency" required className={selectClass}>
            {currencies.map((currency) => (
              <option key={currency} value={currency}>
                {currency}
              </option>
            ))}
          </select>
        </label>
        <label className={labelClass}>
          {t("value")}
          <Input name="value" required inputMode="decimal" />
          <small className="text-meta font-normal text-muted-foreground">{t("valueHint")}</small>
        </label>
        <label className={labelClass}>
          {t("date")}
          <Input name="asOfDate" type="date" required defaultValue={today} max={today} />
        </label>
        {state?.ok === false ? (
          <p role="alert" className="rounded-md bg-loss-soft px-3 py-2 text-sm text-loss-foreground">
            {tErrors(state.code)}
          </p>
        ) : null}
        <Button type="submit" disabled={isPending} className="w-full">
          {isPending ? tForms("saving") : t("submit")}
        </Button>
      </form>
    </Card>
  );
}
