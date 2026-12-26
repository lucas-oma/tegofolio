// SPDX-License-Identifier: AGPL-3.0-only
"use client";

import { Button } from "@tego/ui";
import { useTranslations } from "next-intl";
import { useActionState } from "react";

import { FormError } from "../../../components/forms/form-error";
import { undoInvestmentEntryAction } from "../actions";

type UndoEntryFormProps = {
  readonly positionId: string;
  readonly activityId: string;
  /** Says which entry, for screen readers. */
  readonly description: string;
};

/** Undoes one entry (a reversal; the ledger keeps both). */
export function UndoEntryForm({ positionId, activityId, description }: UndoEntryFormProps) {
  const t = useTranslations("investments");
  const [state, action, isPending] = useActionState(undoInvestmentEntryAction, null);
  return (
    <form action={action} className="flex flex-col items-end gap-2">
      <input type="hidden" name="positionId" value={positionId} />
      <input type="hidden" name="activityId" value={activityId} />
      <Button
        type="submit"
        variant="outline"
        size="small"
        disabled={isPending}
        aria-label={t("undoEntry", { entry: description })}
      >
        {t("undo")}
      </Button>
      <FormError state={state} />
    </form>
  );
}
