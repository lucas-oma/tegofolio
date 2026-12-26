// SPDX-License-Identifier: AGPL-3.0-only
"use client";

import { Button, Input } from "@tego/ui";
import { useTranslations } from "next-intl";
import { useActionState } from "react";

import { endOwnCoverageAction, removeOwnCoverageAction } from "../actions";

const summaryClass = "cursor-pointer text-sm font-medium text-brand-foreground";

/** Sets the last day one of the household's own coverages applies. */
export function EndOwnCoverageForm(props: { readonly ownCoverageId: string; readonly today: string }) {
  const t = useTranslations("ownCoverage");
  const tErrors = useTranslations("errors");
  const tForms = useTranslations("forms");
  const [state, action, isPending] = useActionState(endOwnCoverageAction, null);
  return (
    <details>
      <summary className={summaryClass}>{t("end")}</summary>
      <form action={action} className="mt-3 flex flex-wrap items-end gap-3">
        <input type="hidden" name="ownCoverageId" value={props.ownCoverageId} />
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          {t("endDate")}
          <Input name="effectiveTo" type="date" required defaultValue={props.today} />
        </label>
        <Button type="submit" variant="outline" size="small" disabled={isPending}>
          {isPending ? tForms("saving") : t("endSubmit")}
        </Button>
        {state?.ok === false ? (
          <p role="alert" className="text-sm text-loss-foreground">
            {tErrors(state.code)}
          </p>
        ) : null}
      </form>
    </details>
  );
}

/** Removes one, after saying what that means. */
export function RemoveOwnCoverageForm({ ownCoverageId }: { readonly ownCoverageId: string }) {
  const t = useTranslations("ownCoverage");
  const tErrors = useTranslations("errors");
  const tForms = useTranslations("forms");
  const [state, action, isPending] = useActionState(removeOwnCoverageAction, null);
  return (
    <details>
      <summary className={summaryClass}>{t("remove")}</summary>
      <form action={action} className="mt-3 flex flex-col items-start gap-3">
        <input type="hidden" name="ownCoverageId" value={ownCoverageId} />
        <p className="text-sm text-muted-foreground">{t("removeHint")}</p>
        <Button type="submit" variant="outline" size="small" disabled={isPending}>
          {isPending ? tForms("saving") : t("removeSubmit")}
        </Button>
        {state?.ok === false ? (
          <p role="alert" className="text-sm text-loss-foreground">
            {tErrors(state.code)}
          </p>
        ) : null}
      </form>
    </details>
  );
}
