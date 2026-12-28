// SPDX-License-Identifier: AGPL-3.0-only
"use client";

import { Button } from "@tego/ui";
import { useTranslations } from "next-intl";
import { useActionState } from "react";

import { deleteGoalAction } from "../actions";

/** Deletes a goal, after saying what that means. */
export function DeleteGoalForm({ goalId }: { readonly goalId: string }) {
  const t = useTranslations("goals");
  const tErrors = useTranslations("errors");
  const tForms = useTranslations("forms");
  const [state, action, isPending] = useActionState(deleteGoalAction, null);
  return (
    <details>
      <summary className="cursor-pointer text-sm font-medium text-brand-foreground">{t("delete")}</summary>
      <form action={action} className="mt-3 flex flex-col items-start gap-3">
        <input type="hidden" name="goalId" value={goalId} />
        <p className="text-sm text-muted-foreground">{t("deleteHint")}</p>
        <Button type="submit" variant="outline" size="small" disabled={isPending}>
          {isPending ? tForms("saving") : t("deleteSubmit")}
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
