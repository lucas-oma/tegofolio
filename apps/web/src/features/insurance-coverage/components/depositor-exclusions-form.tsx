// SPDX-License-Identifier: AGPL-3.0-only
"use client";

import { Button } from "@tego/ui";
import { useTranslations } from "next-intl";
import { useActionState } from "react";

import { setDepositorExclusionsAction } from "../actions";
import { DECLARABLE_EXCLUSIONS } from "../coverage-detail-schemas";

type DepositorExclusionsFormProps = {
  readonly householdMemberId: string;
  readonly memberName: string;
  readonly institutionId: string;
  readonly declared: readonly string[];
};

/** A member's links with the institution that can leave their deposits without coverage. */
export function DepositorExclusionsForm(props: DepositorExclusionsFormProps) {
  const t = useTranslations("coverageDetails");
  const tErrors = useTranslations("errors");
  const tForms = useTranslations("forms");
  const [state, action, isPending] = useActionState(setDepositorExclusionsAction, null);
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="householdMemberId" value={props.householdMemberId} />
      <input type="hidden" name="institutionId" value={props.institutionId} />
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-sm font-semibold">{props.memberName}</legend>
        {DECLARABLE_EXCLUSIONS.map((exclusion) => (
          <label key={exclusion} className="flex items-center gap-2 text-sm">
            <input
              // Remounts with the saved value: the form resets its fields after each save.
              key={String(props.declared.includes(exclusion))}
              type="checkbox"
              name="exclusion"
              value={exclusion}
              defaultChecked={props.declared.includes(exclusion)}
              className="size-4 accent-brand"
            />
            {t(`exclusions.${exclusion}`)}
          </label>
        ))}
      </fieldset>
      {state?.ok === false ? (
        <p role="alert" className="rounded-md bg-loss-soft px-3 py-2 text-sm text-loss-foreground">
          {tErrors(state.code)}
        </p>
      ) : null}
      <Button type="submit" variant="outline" size="small" disabled={isPending} className="self-start">
        {isPending ? tForms("saving") : t("saveLinks")}
      </Button>
      <p role="status" className="text-meta text-muted-foreground empty:hidden">
        {state?.ok === true && !isPending ? t("saved") : null}
      </p>
    </form>
  );
}
