// SPDX-License-Identifier: AGPL-3.0-only
"use client";

import { Button, Input } from "@tego/ui";
import { useLocale, useTranslations } from "next-intl";
import { useActionState, useId } from "react";

import { recordReceiptAction, undoReceiptAction } from "../receipt-actions";

type PaymentReceiptControlsProps = {
  readonly cashflowId: string;
  /** Whether something was recorded as received (paid or partial): offers undo. */
  readonly hasReceipt: boolean;
  /** Whether more can be recorded (not fully paid). */
  readonly canRecord: boolean;
  /** Expected amount formatted in the user's locale, prefilled so a normal payment is one click. */
  readonly defaultAmount: string;
  /** The due date, or today if the payment isn't due yet. */
  readonly defaultDate: string;
  readonly today: string;
};

const labelClass = "flex flex-col gap-1.5 text-sm font-medium";

/** Record money received for one expected payment, or undo it (a reversal; the ledger keeps both). */
export function PaymentReceiptControls(props: PaymentReceiptControlsProps) {
  const t = useTranslations("deposits");
  const tErrors = useTranslations("errors");
  const tForms = useTranslations("forms");
  const locale = useLocale();
  const id = useId();
  const [recordState, recordAction, isRecording] = useActionState(recordReceiptAction, null);
  const [undoState, undoAction, isUndoing] = useActionState(undoReceiptAction, null);
  const error =
    recordState?.ok === false ? recordState.code : undoState?.ok === false ? undoState.code : undefined;

  return (
    <div className="flex w-full flex-col gap-2">
      {props.canRecord ? (
        <details>
          <summary className="cursor-pointer text-sm font-semibold text-brand-foreground">
            {t("recordReceipt")}
          </summary>
          <form action={recordAction} className="mt-3 grid gap-3 sm:grid-cols-3">
            <input type="hidden" name="locale" value={locale} />
            <input type="hidden" name="cashflowId" value={props.cashflowId} />
            <label className={labelClass} htmlFor={`${id}-date`}>
              {t("receivedOn")}
              <Input
                id={`${id}-date`}
                name="receivedOn"
                type="date"
                required
                defaultValue={props.defaultDate}
                max={props.today}
              />
            </label>
            <label className={labelClass} htmlFor={`${id}-amount`}>
              {t("receivedAmount")}
              <Input
                id={`${id}-amount`}
                name="amount"
                required
                inputMode="decimal"
                defaultValue={props.defaultAmount}
              />
            </label>
            <label className={labelClass} htmlFor={`${id}-tax`}>
              {t("taxWithheld")}
              <Input id={`${id}-tax`} name="taxWithheld" inputMode="decimal" />
            </label>
            <Button
              type="submit"
              size="small"
              disabled={isRecording}
              className="sm:col-span-3 sm:justify-self-start"
            >
              {isRecording ? tForms("saving") : t("saveReceipt")}
            </Button>
          </form>
        </details>
      ) : null}
      {props.hasReceipt ? (
        <form action={undoAction} className="flex flex-wrap items-center gap-2">
          <input type="hidden" name="locale" value={locale} />
          <input type="hidden" name="cashflowId" value={props.cashflowId} />
          <Button type="submit" variant="outline" size="small" disabled={isUndoing}>
            {t("undoReceipt")}
          </Button>
          <span className="text-meta text-subtle-foreground">{t("undoReceiptHint")}</span>
        </form>
      ) : null}
      {error === undefined ? null : (
        <p role="alert" className="rounded-md bg-loss-soft px-3 py-2 text-sm text-loss-foreground">
          {tErrors(error)}
        </p>
      )}
    </div>
  );
}
