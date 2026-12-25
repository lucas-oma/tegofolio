// SPDX-License-Identifier: AGPL-3.0-only
"use client";

import { Button } from "@tego/ui";
import { useTranslations } from "next-intl";
import { useActionState } from "react";

import { retractInstitutionStatusAction } from "../actions";

/** Undoes one of the household's own markings. */
export function RetractStatusForm({ eventId }: { readonly eventId: string }) {
  const t = useTranslations("resolutions");
  const tErrors = useTranslations("errors");
  const tForms = useTranslations("forms");
  const [state, action, isPending] = useActionState(retractInstitutionStatusAction, null);
  return (
    <form action={action} className="flex flex-wrap items-center gap-3">
      <input type="hidden" name="eventId" value={eventId} />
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
