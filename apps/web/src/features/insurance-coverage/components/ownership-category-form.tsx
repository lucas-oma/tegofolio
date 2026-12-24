// SPDX-License-Identifier: AGPL-3.0-only
"use client";

import { Button } from "@tego/ui";
import { useTranslations } from "next-intl";
import { useActionState } from "react";

import { setOwnershipCategoryAction } from "../actions";

type OwnershipCategoryFormProps = {
  readonly accountId: string;
  readonly ownershipCategory: string | null;
  readonly categories: readonly { readonly id: string; readonly label: string }[];
};

/** The account's ownership category, for schemes that set their cap by category. */
export function OwnershipCategoryForm(props: OwnershipCategoryFormProps) {
  const t = useTranslations("coverageDetails");
  const tErrors = useTranslations("errors");
  const tForms = useTranslations("forms");
  const [state, action, isPending] = useActionState(setOwnershipCategoryAction, null);
  return (
    <form action={action} className="flex flex-wrap items-end gap-3">
      <input type="hidden" name="accountId" value={props.accountId} />
      <label className="flex min-w-48 flex-1 flex-col gap-1.5 text-sm font-medium">
        {t("ownershipCategory")}
        <select
          key={props.ownershipCategory ?? ""}
          name="ownershipCategory"
          defaultValue={props.ownershipCategory ?? ""}
          className="h-10 w-full rounded-md bg-input px-3 text-base text-foreground"
        >
          <option value="">{t("noOwnershipCategory")}</option>
          {props.categories.map(({ id, label }) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <Button type="submit" variant="outline" disabled={isPending}>
        {isPending ? tForms("saving") : t("saveOwnershipCategory")}
      </Button>
      <p className="w-full text-meta text-muted-foreground">{t("ownershipCategoryHint")}</p>
      {state?.ok === false ? (
        <p role="alert" className="w-full rounded-md bg-loss-soft px-3 py-2 text-sm text-loss-foreground">
          {tErrors(state.code)}
        </p>
      ) : null}
    </form>
  );
}
