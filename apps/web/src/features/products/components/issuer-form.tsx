// SPDX-License-Identifier: AGPL-3.0-only
"use client";

import { Button } from "@tego/ui";
import { useTranslations } from "next-intl";
import { useActionState } from "react";

import { setProductIssuerAction } from "../actions";
import { IssuerField, type IssuerChoices } from "./issuer-field";

type IssuerFormProps = {
  readonly positionId: string;
  readonly issuerInstitutionId: string | null;
  readonly choices: IssuerChoices;
};

/** Says who issued a product that's already added. */
export function IssuerForm({ positionId, issuerInstitutionId, choices }: IssuerFormProps) {
  const t = useTranslations("products");
  const tErrors = useTranslations("errors");
  const tForms = useTranslations("forms");
  const [state, action, isPending] = useActionState(setProductIssuerAction, null);
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="positionId" value={positionId} />
      <IssuerField
        key={issuerInstitutionId ?? ""}
        choices={choices}
        issuerInstitutionId={issuerInstitutionId}
      />
      {state?.ok === false ? (
        <p role="alert" className="rounded-md bg-loss-soft px-3 py-2 text-sm text-loss-foreground">
          {tErrors(state.code)}
        </p>
      ) : null}
      <Button type="submit" variant="outline" disabled={isPending} className="self-start">
        {isPending ? tForms("saving") : t("saveIssuer")}
      </Button>
    </form>
  );
}
