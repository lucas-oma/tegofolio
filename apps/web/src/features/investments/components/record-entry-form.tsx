// SPDX-License-Identifier: AGPL-3.0-only
"use client";

import { Button, Input } from "@tego/ui";
import { useLocale, useTranslations } from "next-intl";
import { useActionState, useState } from "react";

import { FormError } from "../../../components/forms/form-error";
import { recordInvestmentEntryAction } from "../actions";

const ENTRY_TYPES = ["buy", "sell", "dividend", "split", "fee"] as const;
type EntryType = (typeof ENTRY_TYPES)[number];

type RecordEntryFormProps = {
  readonly positionId: string;
  readonly today: string;
  /** The first date an entry can have. */
  readonly since: string | undefined;
  /** Products in the same currency the money can come from or go to. */
  readonly moneyProducts: readonly { readonly positionId: string; readonly label: string }[];
};

const labelClass = "flex flex-col gap-1.5 text-sm font-medium";
const hintClass = "text-meta font-normal text-muted-foreground";
const selectClass = "h-10 w-full rounded-md bg-input px-3 text-base text-foreground";

/** Records a purchase, a sale, a dividend, a split or a fee; each type asks only for what it needs. */
export function RecordEntryForm({ positionId, today, since, moneyProducts }: RecordEntryFormProps) {
  const t = useTranslations("investments");
  const tForms = useTranslations("forms");
  const locale = useLocale();
  const [type, setType] = useState<EntryType>("buy");
  const [state, action, isPending] = useActionState(recordInvestmentEntryAction, null);
  const isTrade = type === "buy" || type === "sell";
  return (
    <form
      action={action}
      // Saving resets the fields, so the type goes back to the first one too.
      onReset={() => {
        setType("buy");
      }}
      className="grid gap-4 sm:grid-cols-2"
    >
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="positionId" value={positionId} />
      <label className={labelClass}>
        {t("entryType")}
        <select
          name="type"
          value={type}
          onChange={(event) => {
            setType(ENTRY_TYPES.find((option) => option === event.target.value) ?? "buy");
          }}
          className={selectClass}
        >
          {ENTRY_TYPES.map((option) => (
            <option key={option} value={option}>
              {t(`entryTypes.${option}`)}
            </option>
          ))}
        </select>
      </label>
      <label className={labelClass}>
        {t("entryDate")}
        <Input name="date" type="date" required defaultValue={today} min={since} max={today} />
      </label>
      {isTrade ? (
        <label className={labelClass}>
          {t("entryQuantity")}
          <Input name="quantity" required inputMode="decimal" />
        </label>
      ) : null}
      {type === "split" ? (
        <label className={labelClass}>
          {t("ratio")}
          <Input name="ratio" required inputMode="decimal" />
          <small className={hintClass}>{t("ratioHint")}</small>
        </label>
      ) : (
        <label className={labelClass}>
          {t(`amounts.${type}`)}
          <Input name="amount" required inputMode="decimal" />
          {isTrade ? <small className={hintClass}>{t("amountHint")}</small> : null}
        </label>
      )}
      {isTrade ? (
        <label className={labelClass}>
          {t("fee")}
          <Input name="fee" inputMode="decimal" />
        </label>
      ) : null}
      {type === "split" || moneyProducts.length === 0 ? null : (
        <label className={labelClass}>
          {t(type === "buy" || type === "fee" ? "moneyFrom" : "moneyTo")}
          <select name="moneyPositionId" className={selectClass}>
            <option value="">{t("moneyNone")}</option>
            {moneyProducts.map((product) => (
              <option key={product.positionId} value={product.positionId}>
                {product.label}
              </option>
            ))}
          </select>
          <small className={hintClass}>{t("moneyHint")}</small>
        </label>
      )}
      <FormError state={state} className="sm:col-span-2" />
      <Button type="submit" disabled={isPending} className="sm:col-span-2 sm:justify-self-start">
        {isPending ? tForms("saving") : t("saveEntry")}
      </Button>
    </form>
  );
}
