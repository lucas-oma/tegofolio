// SPDX-License-Identifier: AGPL-3.0-only
"use client";

import { Button, Input } from "@tego/ui";
import { useLocale, useTranslations } from "next-intl";
import { useActionState } from "react";

import { recordClaimPaymentAction } from "../actions";

const labelClass = "flex flex-col gap-1.5 text-sm font-medium";
const selectClass = "h-10 w-full rounded-md bg-input px-3 text-base text-foreground";

type ClaimPaymentFormProps = {
  readonly settlementId: string;
  readonly householdMemberId: string;
  readonly currency: string;
  /** No payment can be dated before the failure. */
  readonly resolutionDate: string;
  readonly today: string;
  /** Whether part of the money wasn't insured, so some may be recovered later. */
  readonly canRecover: boolean;
  /** Where the money can have arrived. */
  readonly products: readonly { readonly positionId: string; readonly label: string }[];
};

/** Records money received for a person's claims. */
export function ClaimPaymentForm(props: ClaimPaymentFormProps) {
  const { settlementId, householdMemberId, currency, resolutionDate, today, canRecover, products } = props;
  const t = useTranslations("settlement.payments");
  const tErrors = useTranslations("errors");
  const tForms = useTranslations("forms");
  const locale = useLocale();
  const [state, action, isPending] = useActionState(recordClaimPaymentAction, null);
  return (
    <form action={action} className="mt-3 grid gap-4 sm:grid-cols-2">
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="settlementId" value={settlementId} />
      <input type="hidden" name="householdMemberId" value={householdMemberId} />
      <input type="hidden" name="currency" value={currency} />
      <label className={labelClass}>
        {t("kind")}
        <select name="kind" className={selectClass}>
          <option value="insurance_payout">{t("kinds.insurance_payout")}</option>
          {canRecover ? <option value="claim_recovery">{t("kinds.claim_recovery")}</option> : null}
        </select>
      </label>
      <label className={labelClass}>
        {t("date")}
        <Input name="receivedOn" type="date" required defaultValue={today} min={resolutionDate} max={today} />
      </label>
      <label className={labelClass}>
        {t("amount", { currency })}
        <Input name="amount" inputMode="decimal" required />
      </label>
      <label className={labelClass}>
        {t("product")}
        <select name="depositToPositionId" defaultValue="" className={selectClass}>
          <option value="">{t("noProduct")}</option>
          {products.map(({ positionId, label }) => (
            <option key={positionId} value={positionId}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <p className="text-meta text-muted-foreground sm:col-span-2">{t("productHint")}</p>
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
