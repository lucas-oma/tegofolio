// SPDX-License-Identifier: AGPL-3.0-only
"use client";

import { Button, Input } from "@tego/ui";
import { useLocale, useTranslations } from "next-intl";
import { useActionState } from "react";

import { transferClaimAction } from "../actions";

const labelClass = "flex flex-col gap-1.5 text-sm font-medium";
const selectClass = "h-10 w-full rounded-md bg-input px-3 text-base text-foreground";

type Option = { readonly positionId: string; readonly label: string };

type TransferClaimFormProps = {
  readonly settlementId: string;
  readonly householdMemberId: string;
  readonly currency: string;
  readonly resolutionDate: string;
  readonly today: string;
  readonly acquirers: readonly { readonly id: string; readonly name: string }[];
  /** Who took over the deposits, if the failure says so; otherwise empty. */
  readonly acquirerId: string;
  /** Closed deposits whose terms may go on there. */
  readonly closedDeposits: readonly Option[];
  /** The household's open products where it can have arrived. */
  readonly products: readonly Option[];
};

/** Moves what a person is still owed to the institution that took it over. */
export function TransferClaimForm(props: TransferClaimFormProps) {
  const { settlementId, householdMemberId, currency, resolutionDate, today } = props;
  const { acquirers, acquirerId, closedDeposits, products } = props;
  const t = useTranslations("settlement.transfers");
  const tErrors = useTranslations("errors");
  const tForms = useTranslations("forms");
  const locale = useLocale();
  const [state, action, isPending] = useActionState(transferClaimAction, null);
  return (
    <form action={action} className="mt-3 grid gap-4 sm:grid-cols-2">
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="settlementId" value={settlementId} />
      <input type="hidden" name="householdMemberId" value={householdMemberId} />
      <input type="hidden" name="currency" value={currency} />
      <label className={labelClass}>
        {t("acquirer")}
        <select name="acquirerInstitutionId" required defaultValue={acquirerId} className={selectClass}>
          <option value="">{t("choose")}</option>
          {acquirers.map(({ id, name }) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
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
        {t("destination")}
        <select name="destination" className={selectClass}>
          <option value="new_savings">{t("newSavings")}</option>
          {closedDeposits.map(({ positionId, label }) => (
            <option key={positionId} value={`same_terms/${positionId}`}>
              {t("sameTerms", { name: label })}
            </option>
          ))}
          {products.map(({ positionId, label }) => (
            <option key={positionId} value={`existing/${positionId}`}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <p className="text-meta text-muted-foreground sm:col-span-2">{t("claimHint")}</p>
      {state?.ok === false ? (
        <p
          role="alert"
          className="rounded-md bg-loss-soft px-3 py-2 text-sm text-loss-foreground sm:col-span-2"
        >
          {tErrors(state.code)}
        </p>
      ) : null}
      <Button type="submit" size="small" disabled={isPending} className="sm:justify-self-start">
        {isPending ? tForms("saving") : t("submitClaim")}
      </Button>
    </form>
  );
}
