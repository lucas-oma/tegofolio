// SPDX-License-Identifier: AGPL-3.0-only
"use client";

import { Button, Card, Input } from "@tego/ui";
import { useLocale, useTranslations } from "next-intl";
import { useActionState, useEffect, useRef, useState } from "react";

import { canHaveIssuer } from "../../products/can-have-issuer";
import { IssuerField, type IssuerChoices } from "../../products/components/issuer-field";
import { addBalanceAction } from "../actions";

export type ProductOption = {
  readonly value: string;
  readonly label: string;
  readonly group: "local" | "generic";
};

type AddBalanceFormProps = {
  readonly accountId: string;
  readonly products: readonly ProductOption[];
  readonly currencies: readonly string[];
  readonly defaultCurrency: string;
  readonly today: string;
  readonly issuers: IssuerChoices;
};

const labelClass = "flex flex-col gap-1.5 text-sm font-medium";
const selectClass = "h-10 w-full rounded-md bg-input px-3 text-base text-foreground";

/** Adds a product (CDA, savings account, …) with its balance on a date. Amounts as the user writes them. */
export function AddBalanceForm({
  accountId,
  products,
  currencies,
  defaultCurrency,
  today,
  issuers,
}: AddBalanceFormProps) {
  const t = useTranslations();
  const locale = useLocale();
  const [state, formAction, isPending] = useActionState(addBalanceAction, null);
  const [product, setProduct] = useState("");
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (state?.ok === true) formRef.current?.reset();
  }, [state]);

  const local = products.filter(({ group }) => group === "local");
  const generic = products.filter(({ group }) => group === "generic");

  return (
    <Card>
      <form ref={formRef} action={formAction} className="grid gap-4 sm:grid-cols-2">
        <input type="hidden" name="locale" value={locale} />
        <input type="hidden" name="accountId" value={accountId} />
        <h2 className="font-serif text-insight font-medium sm:col-span-2">{t("balances.add")}</h2>
        <label className={labelClass}>
          {t("balances.product")}
          <select
            name="product"
            required
            value={product}
            onChange={(event) => {
              setProduct(event.target.value);
            }}
            className={selectClass}
          >
            <option value="" disabled>
              {t("balances.productPlaceholder")}
            </option>
            {local.length > 0 ? (
              <optgroup label={t("balances.product")}>
                {local.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </optgroup>
            ) : null}
            {generic.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        <label className={labelClass}>
          {t("balances.name")}
          <Input name="name" required placeholder={t("balances.namePlaceholder")} />
        </label>
        <label className={labelClass}>
          {t("balances.currency")}
          <select name="currency" required defaultValue={defaultCurrency} className={selectClass}>
            {currencies.map((currency) => (
              <option key={currency} value={currency}>
                {currency}
              </option>
            ))}
          </select>
        </label>
        <label className={labelClass}>
          {t("balances.amount")}
          <Input name="principalAmount" required inputMode="decimal" />
          <small className="text-meta font-normal text-muted-foreground">{t("balances.amountHint")}</small>
        </label>
        <label className={labelClass}>
          {t("balances.accrued")}
          <Input name="accruedInterestAmount" inputMode="decimal" />
        </label>
        <label className={labelClass}>
          {t("balances.asOf")}
          <Input name="asOfDate" type="date" required defaultValue={today} max={today} />
        </label>
        <label className={labelClass}>
          {t("balances.maturity")}
          <Input name="maturityDate" type="date" />
        </label>
        <label className={labelClass}>
          {t("balances.rate")}
          <Input name="annualRatePercent" inputMode="decimal" />
        </label>
        {canHaveIssuer(product.split(":")[0] ?? "") ? <IssuerField choices={issuers} /> : null}
        {state?.ok === false ? (
          <p
            role="alert"
            className="rounded-md bg-loss-soft px-3 py-2 text-sm text-loss-foreground sm:col-span-2"
          >
            {t(`errors.${state.code}`)}
          </p>
        ) : null}
        <Button type="submit" disabled={isPending} className="sm:col-span-2">
          {isPending ? t("forms.saving") : t("balances.submit")}
        </Button>
      </form>
    </Card>
  );
}
