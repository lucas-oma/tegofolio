// SPDX-License-Identifier: AGPL-3.0-only
"use client";

import { Button } from "@tego/ui";
import { useLocale, useTranslations } from "next-intl";
import { useActionState, useState } from "react";

import { correctDepositTermsAction } from "../actions";
import { type DepositFormDefaults } from "../deposit-defaults";
import { DepositTermsFields } from "./deposit-terms-fields";

type CorrectTermsFormProps = {
  readonly positionId: string;
  readonly terms: DepositFormDefaults;
  /** The current values, with numbers as the user writes them. */
  readonly initial: {
    readonly principal: string;
    readonly annualRatePercent: string;
    readonly startDate: string;
    readonly maturityDate: string;
  };
  /** A renewal starts the day the previous deposit was paid. */
  readonly isRenewal: boolean;
};

/** Corrects the terms of a deposit entered with a mistake; recorded payments don't change (ADR-0031). */
export function CorrectTermsForm({ positionId, terms, initial, isRenewal }: CorrectTermsFormProps) {
  const t = useTranslations("products");
  const tErrors = useTranslations("errors");
  const tForms = useTranslations("forms");
  const locale = useLocale();
  const [state, action, isPending] = useActionState(correctDepositTermsAction, null);
  const [chosen, setChosen] = useState(terms);
  return (
    <form action={action} className="grid gap-4 sm:grid-cols-2">
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="positionId" value={positionId} />
      <p className="text-meta text-muted-foreground sm:col-span-2">
        {t("correctHint")} {t("correctFixed")}
      </p>
      <DepositTermsFields
        key={JSON.stringify(initial)}
        terms={chosen}
        onTermsChange={setChosen}
        initial={initial}
        isStartFixed={isRenewal}
      />
      {state === null ? null : state.ok ? (
        <p role="status" className="text-sm text-gain-foreground sm:col-span-2">
          {t("termsSaved")}
        </p>
      ) : (
        <p
          role="alert"
          className="rounded-md bg-loss-soft px-3 py-2 text-sm text-loss-foreground sm:col-span-2"
        >
          {tErrors(state.code)}
        </p>
      )}
      <Button type="submit" variant="outline" disabled={isPending} className="justify-self-start">
        {isPending ? tForms("saving") : t("saveTerms")}
      </Button>
    </form>
  );
}
