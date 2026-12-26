// SPDX-License-Identifier: AGPL-3.0-only
"use client";

import { Button } from "@tego/ui";
import { useTranslations } from "next-intl";
import { useActionState } from "react";

import { undoSettlementAction } from "../actions";

/** Puts everything back as it was before settling. */
export function UndoSettlementForm({ settlementId }: { readonly settlementId: string }) {
  const t = useTranslations("settlement");
  const tErrors = useTranslations("errors");
  const tForms = useTranslations("forms");
  const [state, action, isPending] = useActionState(undoSettlementAction, null);
  return (
    <form action={action} className="flex flex-wrap items-center gap-3">
      <input type="hidden" name="settlementId" value={settlementId} />
      <Button type="submit" variant="outline" size="small" disabled={isPending}>
        {isPending ? tForms("saving") : t("undo")}
      </Button>
      {state?.ok === false ? (
        <p role="alert" className="text-sm text-loss-foreground">
          {tErrors(state.code)}
        </p>
      ) : null}
    </form>
  );
}
