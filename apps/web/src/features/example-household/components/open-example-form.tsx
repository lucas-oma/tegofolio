// SPDX-License-Identifier: AGPL-3.0-only
"use client";

import { Button } from "@tego/ui";
import { useLocale, useTranslations } from "next-intl";
import { useActionState } from "react";

import { openExampleAction } from "../actions";

type OpenExampleFormProps = {
  /** Countries with an example, or only the one to open again. */
  readonly jurisdictions: readonly { readonly value: string; readonly label: string }[];
  readonly hasExample: boolean;
};

/** Offers the example household: one button per country, or one to open it again (ADR-0032). */
export function OpenExampleForm({ jurisdictions, hasExample }: OpenExampleFormProps) {
  const t = useTranslations("example");
  const tErrors = useTranslations("errors");
  const locale = useLocale();
  const [state, action, isPending] = useActionState(openExampleAction, null);
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="locale" value={locale} />
      <p className="font-medium">{t("offer")}</p>
      <p className="text-meta text-muted-foreground">{t("offerHint")}</p>
      <div className="flex flex-wrap gap-3">
        {(hasExample ? jurisdictions.slice(0, 1) : jurisdictions).map(({ value, label }) => (
          <Button
            key={value}
            type="submit"
            name="jurisdictionCode"
            value={value}
            variant="outline"
            disabled={isPending}
          >
            {hasExample ? t("openAgain") : t("open", { country: label })}
          </Button>
        ))}
      </div>
      {isPending ? (
        <p role="status" className="text-meta text-muted-foreground">
          {t("preparing")}
        </p>
      ) : null}
      {state?.ok === false ? (
        <p role="alert" className="rounded-md bg-loss-soft px-3 py-2 text-sm text-loss-foreground">
          {tErrors(state.code)}
        </p>
      ) : null}
    </form>
  );
}
