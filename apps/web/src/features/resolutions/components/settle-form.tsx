// SPDX-License-Identifier: AGPL-3.0-only
"use client";

import { Button, Input } from "@tego/ui";
import { useLocale, useTranslations } from "next-intl";
import { useActionState } from "react";

import { settleInstitutionAction } from "../actions";

type SettleFormProps = {
  readonly institutionId: string;
  readonly positionIds: readonly string[];
  /** One per person and currency, with amounts already written in the person's format. */
  readonly shares: readonly {
    readonly householdMemberId: string;
    readonly ownerName: string;
    readonly currency: string;
    readonly insured: string;
    readonly netted: string;
    readonly claim: string;
    /** The person's debts there; `null` when they have none. */
    readonly debt: string | null;
  }[];
};

/** The split Tego proposes, to correct with the authority's figures and confirm. */
export function SettleForm({ institutionId, positionIds, shares }: SettleFormProps) {
  const t = useTranslations("settlement");
  const tErrors = useTranslations("errors");
  const tForms = useTranslations("forms");
  const locale = useLocale();
  const [state, action, isPending] = useActionState(settleInstitutionAction, null);
  return (
    <form action={action} className="flex flex-col gap-6">
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="institutionId" value={institutionId} />
      {positionIds.map((positionId) => (
        <input key={positionId} type="hidden" name="positionId" value={positionId} />
      ))}
      {shares.map(({ householdMemberId, ownerName, currency, debt, ...amounts }) => {
        const key = `${householdMemberId}/${currency}`;
        return (
          <fieldset key={key} className="grid gap-4 sm:grid-cols-3">
            <legend className="mb-3 text-row-title font-semibold">
              {t("person", { name: ownerName, currency })}
            </legend>
            <input type="hidden" name="share" value={key} />
            {(["insured", "netted", "claim"] as const).map((bucket) => (
              <label key={bucket} className="flex flex-col gap-1.5 text-sm font-medium">
                {t(`fields.${bucket}`)}
                <Input
                  name={`${bucket}-${key}`}
                  inputMode="decimal"
                  defaultValue={amounts[bucket]}
                  required
                />
                {bucket === "netted" && debt !== null ? (
                  <small className="text-meta font-normal text-muted-foreground">
                    {t("debtHint", { amount: debt })}
                  </small>
                ) : null}
              </label>
            ))}
          </fieldset>
        );
      })}
      {state?.ok === false ? (
        <p role="alert" className="rounded-md bg-loss-soft px-3 py-2 text-sm text-loss-foreground">
          {tErrors(state.code)}
        </p>
      ) : null}
      <Button type="submit" disabled={isPending}>
        {isPending ? tForms("saving") : t("submit")}
      </Button>
    </form>
  );
}
