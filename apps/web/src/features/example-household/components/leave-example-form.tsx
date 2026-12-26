// SPDX-License-Identifier: AGPL-3.0-only
"use client";

import { Button } from "@tego/ui";
import { useLocale, useTranslations } from "next-intl";
import { useActionState } from "react";

import { leaveExampleAction } from "../actions";

/** Goes back to the person's own household. */
export function LeaveExampleForm() {
  const t = useTranslations("example");
  const tErrors = useTranslations("errors");
  const locale = useLocale();
  const [state, action, isPending] = useActionState(leaveExampleAction, null);
  return (
    <form action={action}>
      <input type="hidden" name="locale" value={locale} />
      <Button type="submit" size="small" disabled={isPending}>
        {t("leave")}
      </Button>
      {state?.ok === false ? (
        <p role="alert" className="mt-2 text-sm text-loss-foreground">
          {tErrors(state.code)}
        </p>
      ) : null}
    </form>
  );
}
