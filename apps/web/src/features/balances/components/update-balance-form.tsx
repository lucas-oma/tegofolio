// SPDX-License-Identifier: AGPL-3.0-only
"use client";

import { Button, Input } from "@tego/ui";
import { useLocale, useTranslations } from "next-intl";
import { useActionState } from "react";

import { recordBalanceAction } from "../actions";

type UpdateBalanceFormProps = {
  readonly positionId: string;
  readonly isDebt: boolean;
  readonly today: string;
};

const labelClass = "flex flex-col gap-1.5 text-sm font-medium";

/** Records a new balance for a product tracked by balance; earlier balances stay in the history. */
export function UpdateBalanceForm({ positionId, isDebt, today }: UpdateBalanceFormProps) {
  const t = useTranslations("balances.update");
  const tErrors = useTranslations("errors");
  const tForms = useTranslations("forms");
  const locale = useLocale();
  const [state, action, isPending] = useActionState(recordBalanceAction, null);
  return (
    <form action={action} className="grid gap-4 sm:grid-cols-2">
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="positionId" value={positionId} />
      <label className={labelClass}>
        {isDebt ? t("owed") : t("amount")}
        <Input name="principalAmount" required inputMode="decimal" />
      </label>
      <label className={labelClass}>
        {t("date")}
        <Input name="asOfDate" type="date" required defaultValue={today} max={today} />
      </label>
      <label className={labelClass}>
        {isDebt ? t("overdue") : t("interest")}
        <Input name={isDebt ? "overdueAmount" : "accruedInterestAmount"} inputMode="decimal" />
      </label>
      {state?.ok === false ? (
        <p
          role="alert"
          className="rounded-md bg-loss-soft px-3 py-2 text-sm text-loss-foreground sm:col-span-2"
        >
          {tErrors(state.code)}
        </p>
      ) : null}
      <Button type="submit" variant="outline" disabled={isPending} className="self-end">
        {isPending ? tForms("saving") : t("submit")}
      </Button>
    </form>
  );
}
