// SPDX-License-Identifier: AGPL-3.0-only
"use client";

import { Button } from "@tego/ui";
import { useLocale, useTranslations } from "next-intl";
import { useActionState } from "react";

import { FormError } from "../../../components/forms/form-error";
import { openHouseholdAction } from "../actions";

/** Opens one of the person's households. */
export function OpenHouseholdForm({ id, name }: { readonly id: string; readonly name: string }) {
  const t = useTranslations("households");
  const locale = useLocale();
  const [state, action, isPending] = useActionState(openHouseholdAction, null);
  return (
    <form action={action} className="flex flex-col items-start gap-3">
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="id" value={id} />
      <Button
        type="submit"
        size="small"
        variant="outline"
        aria-label={t("openNamed", { name })}
        disabled={isPending}
      >
        {t("open")}
      </Button>
      <FormError state={state} />
    </form>
  );
}
