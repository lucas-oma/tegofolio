// SPDX-License-Identifier: AGPL-3.0-only
"use client";

import { Button } from "@tego/ui";
import { useLocale, useTranslations } from "next-intl";
import { useActionState } from "react";

import { type ActionResult } from "../../server/action-result";

type DeleteFormProps = {
  /** What to delete, sent as `id`. */
  readonly id: string;
  /** Opens the explanation and the button that confirms. */
  readonly title: string;
  readonly hint: string;
  readonly confirm: string;
  readonly action: (previous: ActionResult | null, formData: FormData) => Promise<ActionResult>;
};

/** Deletes an account or a product in two steps: what it means, then a button that confirms. */
export function DeleteForm({ id, title, hint, confirm, action }: DeleteFormProps) {
  const locale = useLocale();
  const tErrors = useTranslations("errors");
  const tForms = useTranslations("forms");
  const [state, formAction, isPending] = useActionState(action, null);
  return (
    <details>
      <summary className="cursor-pointer text-sm font-medium text-loss-foreground">{title}</summary>
      <form action={formAction} className="mt-3 flex flex-col gap-3">
        <input type="hidden" name="locale" value={locale} />
        <input type="hidden" name="id" value={id} />
        <p className="text-meta text-muted-foreground">{hint}</p>
        {state?.ok === false ? (
          <p role="alert" className="rounded-md bg-loss-soft px-3 py-2 text-sm text-loss-foreground">
            {tErrors(state.code)}
          </p>
        ) : null}
        <Button type="submit" variant="outline" disabled={isPending} className="self-start">
          {isPending ? tForms("saving") : confirm}
        </Button>
      </form>
    </details>
  );
}
