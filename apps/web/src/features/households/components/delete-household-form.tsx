// SPDX-License-Identifier: AGPL-3.0-only
"use client";

import { Button, buttonVariants, Input } from "@tego/ui";
import { useLocale, useTranslations } from "next-intl";
import { useActionState } from "react";

import { FormError } from "../../../components/forms/form-error";
import { deleteHouseholdAction } from "../actions";

/** Deletes a household for good: offers a copy first, then asks for its name and the person's password. */
export function DeleteHouseholdForm({ id, name }: { readonly id: string; readonly name: string }) {
  const t = useTranslations("households");
  const tCopy = useTranslations("householdCopy");
  const tForms = useTranslations("forms");
  const locale = useLocale();
  const [state, action, isPending] = useActionState(deleteHouseholdAction, null);
  return (
    <details>
      <summary className="cursor-pointer text-sm font-medium text-loss-foreground">{t("delete")}</summary>
      <form action={action} className="mt-3 flex flex-col gap-4">
        <input type="hidden" name="locale" value={locale} />
        <input type="hidden" name="id" value={id} />
        <p className="text-sm">{t("deleteLead", { name })}</p>
        <div className="flex flex-col items-start gap-2">
          <p className="text-meta text-muted-foreground">{t("deleteCopyFirst")}</p>
          <a
            href={`/api/household-copies/${id}`}
            download
            className={buttonVariants({ variant: "secondary", size: "small" })}
          >
            {tCopy("download")}
          </a>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            {t("deleteName")}
            <Input name="householdName" autoComplete="off" required />
          </label>
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            {t("password")}
            <Input name="password" type="password" autoComplete="current-password" required />
          </label>
        </div>
        <FormError state={state} />
        <Button type="submit" variant="outline" disabled={isPending} className="self-start">
          {isPending ? tForms("saving") : t("deleteConfirm")}
        </Button>
      </form>
    </details>
  );
}
