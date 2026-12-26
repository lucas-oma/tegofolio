// SPDX-License-Identifier: AGPL-3.0-only
"use client";

import { Button } from "@tego/ui";
import { useTranslations } from "next-intl";
import { useActionState } from "react";

import { FormError } from "../../../components/forms/form-error";
import { undoAssetSaleAction } from "../actions";

/** Undoes an asset's sale, for one recorded by mistake. */
export function UndoSaleForm({ assetId }: { readonly assetId: string }) {
  const t = useTranslations("assets");
  const tForms = useTranslations("forms");
  const [state, action, isPending] = useActionState(undoAssetSaleAction, null);
  return (
    <form action={action} className="flex flex-col items-start gap-2">
      <input type="hidden" name="assetId" value={assetId} />
      <Button type="submit" variant="outline" size="small" disabled={isPending}>
        {isPending ? tForms("saving") : t("undoSale")}
      </Button>
      <FormError state={state} />
    </form>
  );
}
