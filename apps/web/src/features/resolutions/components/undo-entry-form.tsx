// SPDX-License-Identifier: AGPL-3.0-only
"use client";

import { Button } from "@tego/ui";
import { useTranslations } from "next-intl";
import { useActionState } from "react";

import { removePayoutStageAction, undoClaimPaymentAction, undoTransferAction } from "../actions";

/** Undoes a payment recorded for a claim. */
export function UndoClaimPaymentForm(props: { readonly settlementId: string; readonly activityId: string }) {
  const t = useTranslations("settlement.payments");
  return <UndoEntryForm action={undoClaimPaymentAction} fields={props} label={t("undo")} />;
}

/** Removes one of the household's own payout stages. */
export function RemovePayoutStageForm(props: { readonly stageId: string }) {
  const t = useTranslations("settlement.stages");
  return <UndoEntryForm action={removePayoutStageAction} fields={props} label={t("remove")} />;
}

/** Puts a moved product back at the failed institution. */
export function UndoTransferForm(props: { readonly positionId: string }) {
  const t = useTranslations("settlement.transfers");
  return <UndoEntryForm action={undoTransferAction} fields={props} label={t("undo")} />;
}

function UndoEntryForm(props: {
  readonly action: typeof undoClaimPaymentAction;
  readonly fields: Readonly<Record<string, string>>;
  readonly label: string;
}) {
  const tErrors = useTranslations("errors");
  const tForms = useTranslations("forms");
  const [state, action, isPending] = useActionState(props.action, null);
  return (
    <form action={action} className="flex flex-wrap items-center gap-3">
      {Object.entries(props.fields).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      <Button type="submit" variant="outline" size="small" disabled={isPending}>
        {isPending ? tForms("saving") : props.label}
      </Button>
      {state?.ok === false ? (
        <p role="alert" className="text-sm text-loss-foreground">
          {tErrors(state.code)}
        </p>
      ) : null}
    </form>
  );
}
