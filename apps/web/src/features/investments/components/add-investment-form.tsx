// SPDX-License-Identifier: AGPL-3.0-only
"use client";

import { Button, Card, Input } from "@tego/ui";
import { useLocale, useTranslations } from "next-intl";
import { useActionState } from "react";

import { FormError } from "../../../components/forms/form-error";
import { type ProductOption } from "../../balances/components/add-balance-form";
import { addInvestmentAction } from "../actions";

type AddInvestmentFormProps = {
  readonly accountId: string;
  readonly products: readonly ProductOption[];
  readonly currencies: readonly string[];
  readonly defaultCurrency: string;
  readonly today: string;
};

const labelClass = "flex flex-col gap-1.5 text-sm font-medium";
const hintClass = "text-meta font-normal text-muted-foreground";
const selectClass = "h-10 w-full rounded-md bg-input px-3 text-base text-foreground";

/** Adds a share, a fund or a coin: how many units, and their cost and price if known. */
export function AddInvestmentForm(props: AddInvestmentFormProps) {
  const t = useTranslations("investments");
  const tForms = useTranslations("forms");
  const locale = useLocale();
  const [state, action, isPending] = useActionState(addInvestmentAction, null);
  return (
    <Card>
      <form action={action} className="grid gap-4 sm:grid-cols-2">
        <input type="hidden" name="locale" value={locale} />
        <input type="hidden" name="accountId" value={props.accountId} />
        <h2 className="font-serif text-insight font-medium sm:col-span-2">{t("add")}</h2>
        <label className={labelClass}>
          {t("type")}
          <select name="product" required className={selectClass}>
            {props.products.map(({ value, label }) => (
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
          {t("symbol")}
          <Input name="symbol" maxLength={30} />
          <small className={hintClass}>{t("symbolHint")}</small>
        </label>
        <label className={labelClass}>
          {t("currency")}
          <select name="currency" required defaultValue={props.defaultCurrency} className={selectClass}>
            {props.currencies.map((currency) => (
              <option key={currency} value={currency}>
                {currency}
              </option>
            ))}
          </select>
        </label>
        <label className={labelClass}>
          {t("quantity")}
          <Input name="quantity" required inputMode="decimal" />
          <small className={hintClass}>{t("quantityHint")}</small>
        </label>
        <label className={labelClass}>
          {t("since")}
          <Input name="date" type="date" required defaultValue={props.today} max={props.today} />
          <small className={hintClass}>{t("sinceHint")}</small>
        </label>
        <label className={labelClass}>
          {t("cost")}
          <Input name="cost" inputMode="decimal" />
          <small className={hintClass}>{t("costHint")}</small>
        </label>
        <label className={labelClass}>
          {t("priceToday")}
          <Input name="price" inputMode="decimal" />
          <small className={hintClass}>{t("priceTodayHint")}</small>
        </label>
        <FormError state={state} className="sm:col-span-2" />
        <Button type="submit" disabled={isPending} className="sm:col-span-2">
          {isPending ? tForms("saving") : t("submit")}
        </Button>
      </form>
    </Card>
  );
}
