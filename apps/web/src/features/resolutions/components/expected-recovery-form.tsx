// SPDX-License-Identifier: AGPL-3.0-only
"use client";

import { Button, Input } from "@tego/ui";
import { useLocale, useTranslations } from "next-intl";
import { useActionState } from "react";

import { setExpectedRecoveryAction } from "../actions";

type ExpectedRecoveryFormProps = {
  readonly settlementId: string;
  readonly householdMemberId: string;
  readonly currency: string;
  /** The current estimate in the person's format, or empty. */
  readonly expected: string;
};

/** How much of the uncovered claim the person expects to recover: what it counts for in net worth. */
export function ExpectedRecoveryForm(props: ExpectedRecoveryFormProps) {
  const { settlementId, householdMemberId, currency, expected } = props;
  const t = useTranslations("settlement.estimate");
  const tErrors = useTranslations("errors");
  const tForms = useTranslations("forms");
  const locale = useLocale();
  const [state, action, isPending] = useActionState(setExpectedRecoveryAction, null);
  return (
    <form action={action} className="mt-3 grid gap-4 sm:grid-cols-2">
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="settlementId" value={settlementId} />
      <input type="hidden" name="householdMemberId" value={householdMemberId} />
      <input type="hidden" name="currency" value={currency} />
      <label className="flex flex-col gap-1.5 text-sm font-medium sm:col-span-2">
        {t("amount", { currency })}
        <Input key={expected} name="expected" inputMode="decimal" defaultValue={expected} />
        <small className="text-meta font-normal text-muted-foreground">{t("hint")}</small>
      </label>
      {state?.ok === false ? (
        <p
          role="alert"
          className="rounded-md bg-loss-soft px-3 py-2 text-sm text-loss-foreground sm:col-span-2"
        >
          {tErrors(state.code)}
        </p>
      ) : null}
      <Button type="submit" size="small" disabled={isPending} className="sm:justify-self-start">
        {isPending ? tForms("saving") : t("submit")}
      </Button>
    </form>
  );
}
