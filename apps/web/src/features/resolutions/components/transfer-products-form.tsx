// SPDX-License-Identifier: AGPL-3.0-only
"use client";

import { Button, Input } from "@tego/ui";
import { useLocale, useTranslations } from "next-intl";
import { useActionState } from "react";

import { transferPositionsAction } from "../actions";

const labelClass = "flex flex-col gap-1.5 text-sm font-medium";
const selectClass = "h-10 w-full rounded-md bg-input px-3 text-base text-foreground";

type TransferProductsFormProps = {
  readonly institutionId: string;
  readonly resolutionDate: string;
  readonly today: string;
  readonly acquirers: readonly { readonly id: string; readonly name: string }[];
  /** Who took over the deposits, if the failure says so; otherwise empty. */
  readonly acquirerId: string;
  readonly products: readonly {
    readonly positionId: string;
    readonly name: string;
    readonly isDebt: boolean;
  }[];
};

/** Moves whole products to the institution that took them over. */
export function TransferProductsForm(props: TransferProductsFormProps) {
  const { institutionId, resolutionDate, today, acquirers, acquirerId, products } = props;
  const t = useTranslations("settlement.transfers");
  const tErrors = useTranslations("errors");
  const tForms = useTranslations("forms");
  const locale = useLocale();
  const [state, action, isPending] = useActionState(transferPositionsAction, null);
  return (
    <form action={action} className="mt-3 grid gap-4 sm:grid-cols-2">
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="institutionId" value={institutionId} />
      <fieldset className="flex flex-col gap-2 text-sm sm:col-span-2">
        <legend className="mb-2 font-medium">{t("products")}</legend>
        {products.map(({ positionId, name, isDebt }) => (
          <label key={positionId} className="flex items-center gap-2">
            <input type="checkbox" name="positionId" value={positionId} defaultChecked={!isDebt} />
            {isDebt ? t("debt", { name }) : name}
          </label>
        ))}
      </fieldset>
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
        <Input
          name="transferredOn"
          type="date"
          required
          defaultValue={today}
          min={resolutionDate}
          max={today}
        />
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
        {isPending ? tForms("saving") : t("submitProducts")}
      </Button>
    </form>
  );
}
