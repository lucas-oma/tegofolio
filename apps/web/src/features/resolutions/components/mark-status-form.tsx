// SPDX-License-Identifier: AGPL-3.0-only
"use client";

import { INSTITUTION_STATUSES } from "@tego/core";
import { Button, Input } from "@tego/ui";
import { useLocale, useTranslations } from "next-intl";
import { useActionState, useState } from "react";

import { markInstitutionStatusAction } from "../actions";

type MarkStatusFormProps = {
  readonly institutionId: string;
  readonly today: string;
  /** Who could take over the deposits. */
  readonly acquirers: readonly { readonly id: string; readonly name: string }[];
  /** The country's currency, and the others the household has at the institution. */
  readonly quoteCurrency: string;
  readonly foreignCurrencies: readonly string[];
};

const labelClass = "flex flex-col gap-1.5 text-sm font-medium";
const selectClass = "h-10 w-full rounded-md bg-input px-3 text-base text-foreground";

/** Marks an institution's status for this household only; a failure asks for its known details. */
export function MarkStatusForm(props: MarkStatusFormProps) {
  const { institutionId, today, acquirers, quoteCurrency, foreignCurrencies } = props;
  const t = useTranslations("resolutions.form");
  const tStatuses = useTranslations("institutionStatuses");
  const tErrors = useTranslations("errors");
  const tForms = useTranslations("forms");
  const locale = useLocale();
  const [state, action, isPending] = useActionState(markInstitutionStatusAction, null);
  const [status, setStatus] = useState<string>("in_resolution");
  const isFailure = status === "in_resolution";
  return (
    <form action={action} className="grid gap-4 sm:grid-cols-2">
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="institutionId" value={institutionId} />
      <input type="hidden" name="status" value={status} />
      <label className={labelClass}>
        {t("status")}
        <select
          value={status}
          onChange={(event) => {
            setStatus(event.target.value);
          }}
          className={selectClass}
        >
          {INSTITUTION_STATUSES.map((option) => (
            <option key={option} value={option}>
              {tStatuses(option)}
            </option>
          ))}
        </select>
      </label>
      <label className={labelClass}>
        {t("date")}
        <Input name="effectiveDate" type="date" required defaultValue={today} max={today} />
      </label>
      {isFailure ? (
        <>
          <p className="text-meta text-muted-foreground sm:col-span-2">{t("failureHint")}</p>
          <label className={labelClass}>
            {t("acquirer")}
            <select name="acquirerInstitutionId" defaultValue="" className={selectClass}>
              <option value="">{t("noAcquirer")}</option>
              {acquirers.map(({ id, name }) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <input type="hidden" name="quoteCurrency" value={quoteCurrency} />
          {foreignCurrencies.map((currency) => (
            <label key={currency} className={labelClass}>
              {t("rate", { currency, quote: quoteCurrency })}
              <input type="hidden" name="rateCurrency" value={currency} />
              <Input name={`rate-${currency}`} inputMode="decimal" />
              <small className="text-meta font-normal text-muted-foreground">{t("rateHint")}</small>
            </label>
          ))}
        </>
      ) : null}
      <label className={`${labelClass} sm:col-span-2`}>
        {t("note")}
        <Input name="note" maxLength={500} />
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
  );
}
