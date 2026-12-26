// SPDX-License-Identifier: AGPL-3.0-only
"use client";

import { Button, Input } from "@tego/ui";
import { useLocale, useTranslations } from "next-intl";
import { useActionState } from "react";

import { FormError } from "../../../components/forms/form-error";
import { sellPhysicalAssetAction } from "../actions";

type SellAssetFormProps = {
  readonly assetId: string;
  readonly today: string;
  /** The asset's first day. */
  readonly since: string;
  /** Products in its currency the money can go to. */
  readonly moneyProducts: readonly { readonly positionId: string; readonly label: string }[];
};

const selectClass = "h-10 w-full rounded-md bg-input px-3 text-base text-foreground";
const labelClass = "flex flex-col gap-1.5 text-sm font-medium";

/** Records that an asset was sold, and where the money went if the person says so. */
export function SellAssetForm({ assetId, today, since, moneyProducts }: SellAssetFormProps) {
  const t = useTranslations("assets");
  const tForms = useTranslations("forms");
  const locale = useLocale();
  const [state, action, isPending] = useActionState(sellPhysicalAssetAction, null);
  return (
    <form action={action} className="grid gap-4 sm:grid-cols-2">
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="assetId" value={assetId} />
      <p className="text-meta text-muted-foreground sm:col-span-2">{t("saleIntro")}</p>
      <label className={labelClass}>
        {t("saleAmount")}
        <Input name="value" required inputMode="decimal" />
      </label>
      <label className={labelClass}>
        {t("soldOn")}
        <Input name="soldOn" type="date" required defaultValue={today} min={since} max={today} />
      </label>
      {moneyProducts.length === 0 ? null : (
        <label className={`${labelClass} sm:col-span-2`}>
          {t("saleMoneyTo")}
          <select name="moneyPositionId" className={selectClass}>
            <option value="">{t("saleMoneyNone")}</option>
            {moneyProducts.map(({ positionId, label }) => (
              <option key={positionId} value={positionId}>
                {label}
              </option>
            ))}
          </select>
          <span className="text-meta font-normal text-muted-foreground">{t("saleMoneyHint")}</span>
        </label>
      )}
      <FormError state={state} className="sm:col-span-2" />
      <Button type="submit" variant="outline" disabled={isPending} className="sm:justify-self-start">
        {isPending ? tForms("saving") : t("saveSale")}
      </Button>
    </form>
  );
}
