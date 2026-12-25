// SPDX-License-Identifier: AGPL-3.0-only
"use client";

import { Button, Card, Input } from "@tego/ui";
import { useLocale, useTranslations } from "next-intl";
import { useActionState } from "react";

import { addBalanceAction } from "../actions";

type AddDebtFormProps = {
  readonly accountId: string;
  readonly currencies: readonly string[];
  readonly defaultCurrency: string;
  readonly today: string;
};

const labelClass = "flex flex-col gap-1.5 text-sm font-medium";

/** Adds money owed to the account's institution: a loan, a card balance, an overdraft. */
export function AddDebtForm({ accountId, currencies, defaultCurrency, today }: AddDebtFormProps) {
  const t = useTranslations("debts");
  const tErrors = useTranslations("errors");
  const tForms = useTranslations("forms");
  const locale = useLocale();
  const [state, action, isPending] = useActionState(addBalanceAction, null);
  return (
    <Card>
      <form action={action} className="grid gap-4 sm:grid-cols-2">
        <input type="hidden" name="locale" value={locale} />
        <input type="hidden" name="accountId" value={accountId} />
        <input type="hidden" name="product" value="liability" />
        <div className="flex flex-col gap-1 sm:col-span-2">
          <h2 className="font-serif text-insight font-medium">{t("add")}</h2>
          <p className="text-meta text-muted-foreground">{t("intro")}</p>
        </div>
        <label className={labelClass}>
          {t("name")}
          <Input name="name" required maxLength={120} placeholder={t("namePlaceholder")} />
        </label>
        <label className={labelClass}>
          {t("currency")}
          <select
            name="currency"
            required
            defaultValue={defaultCurrency}
            className="h-10 w-full rounded-md bg-input px-3 text-base text-foreground"
          >
            {currencies.map((currency) => (
              <option key={currency} value={currency}>
                {currency}
              </option>
            ))}
          </select>
        </label>
        <label className={labelClass}>
          {t("amount")}
          <Input name="principalAmount" required inputMode="decimal" />
          <small className="text-meta font-normal text-muted-foreground">{t("amountHint")}</small>
        </label>
        <label className={labelClass}>
          {t("overdue")}
          <Input name="overdueAmount" inputMode="decimal" />
          <small className="text-meta font-normal text-muted-foreground">{t("overdueHint")}</small>
        </label>
        <label className={labelClass}>
          {t("asOf")}
          <Input name="asOfDate" type="date" required defaultValue={today} max={today} />
        </label>
        {state?.ok === false ? (
          <p
            role="alert"
            className="rounded-md bg-loss-soft px-3 py-2 text-sm text-loss-foreground sm:col-span-2"
          >
            {tErrors(state.code)}
          </p>
        ) : null}
        <Button type="submit" disabled={isPending} className="sm:col-span-2">
          {isPending ? tForms("saving") : t("submit")}
        </Button>
      </form>
    </Card>
  );
}
