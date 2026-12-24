// SPDX-License-Identifier: AGPL-3.0-only
"use client";

import { DEPOSIT_PURPOSES } from "@tego/core";
import { Button } from "@tego/ui";
import { useTranslations } from "next-intl";
import { useActionState } from "react";

import { setDepositPurposeAction } from "../actions";

type DepositPurposeFormProps = {
  readonly positionId: string;
  readonly depositPurpose: string | null;
};

/** What a deposit is for, when that can change its coverage. */
export function DepositPurposeForm({ positionId, depositPurpose }: DepositPurposeFormProps) {
  const t = useTranslations("coverageDetails");
  const tErrors = useTranslations("errors");
  const tForms = useTranslations("forms");
  const [state, action, isPending] = useActionState(setDepositPurposeAction, null);
  return (
    <form action={action} className="flex flex-wrap items-end gap-3">
      <input type="hidden" name="positionId" value={positionId} />
      <label className="flex min-w-48 flex-1 flex-col gap-1.5 text-sm font-medium">
        {t("purpose")}
        <select
          key={depositPurpose ?? ""}
          name="depositPurpose"
          defaultValue={depositPurpose ?? ""}
          className="h-10 w-full rounded-md bg-input px-3 text-base text-foreground"
        >
          <option value="">{t("noPurpose")}</option>
          {DEPOSIT_PURPOSES.map((purpose) => (
            <option key={purpose} value={purpose}>
              {t(`purposes.${purpose}`)}
            </option>
          ))}
        </select>
      </label>
      <Button type="submit" variant="outline" disabled={isPending}>
        {isPending ? tForms("saving") : t("savePurpose")}
      </Button>
      <p className="w-full text-meta text-muted-foreground">{t("purposeHint")}</p>
      {state?.ok === false ? (
        <p role="alert" className="w-full rounded-md bg-loss-soft px-3 py-2 text-sm text-loss-foreground">
          {tErrors(state.code)}
        </p>
      ) : null}
    </form>
  );
}
