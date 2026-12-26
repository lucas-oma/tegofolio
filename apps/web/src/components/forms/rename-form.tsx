// SPDX-License-Identifier: AGPL-3.0-only
"use client";

import { Button, Input } from "@tego/ui";
import { useTranslations } from "next-intl";
import { useActionState } from "react";

import { type ActionResult } from "../../server/action-result";

type RenameFormProps = {
  /** What to rename, sent as `id`. */
  readonly id: string;
  readonly name: string;
  readonly action: (previous: ActionResult | null, formData: FormData) => Promise<ActionResult>;
};

/** Changes the name of an account or a product. */
export function RenameForm({ id, name, action }: RenameFormProps) {
  const t = useTranslations("products");
  const tErrors = useTranslations("errors");
  const tForms = useTranslations("forms");
  const [state, formAction, isPending] = useActionState(action, null);
  return (
    <form action={formAction} className="flex flex-wrap items-end gap-3">
      <input type="hidden" name="id" value={id} />
      <label className="flex min-w-48 flex-1 flex-col gap-1.5 text-sm font-medium">
        {t("rename")}
        <Input key={name} name="name" required maxLength={120} defaultValue={name} />
      </label>
      <Button type="submit" variant="outline" disabled={isPending}>
        {isPending ? tForms("saving") : t("saveName")}
      </Button>
      {state?.ok === false ? (
        <p role="alert" className="w-full rounded-md bg-loss-soft px-3 py-2 text-sm text-loss-foreground">
          {tErrors(state.code)}
        </p>
      ) : null}
    </form>
  );
}
