// SPDX-License-Identifier: AGPL-3.0-only
"use client";

import { Button } from "@tego/ui";
import { useTranslations } from "next-intl";
import { useActionState } from "react";

import { setSecondaryMarketAcquisitionAction } from "../actions";

type SecondaryMarketFormProps = {
  readonly positionId: string;
  readonly isSecondaryMarketAcquisition: boolean;
};

/** Whether a time deposit was bought from another holder, which can delay an insurance payout. */
export function SecondaryMarketForm(props: SecondaryMarketFormProps) {
  const { positionId, isSecondaryMarketAcquisition } = props;
  const t = useTranslations("coverageDetails");
  const tErrors = useTranslations("errors");
  const tForms = useTranslations("forms");
  const [state, action, isPending] = useActionState(setSecondaryMarketAcquisitionAction, null);
  return (
    <form action={action} className="flex flex-wrap items-center gap-3">
      <input type="hidden" name="positionId" value={positionId} />
      <label className="flex min-w-48 flex-1 items-center gap-2 text-sm font-medium">
        <input
          key={String(isSecondaryMarketAcquisition)}
          type="checkbox"
          name="isSecondaryMarketAcquisition"
          defaultChecked={isSecondaryMarketAcquisition}
          className="size-4 accent-brand"
        />
        {t("secondaryMarket")}
      </label>
      <Button type="submit" variant="outline" disabled={isPending}>
        {isPending ? tForms("saving") : t("saveSecondaryMarket")}
      </Button>
      <p className="w-full text-meta text-muted-foreground">{t("secondaryMarketHint")}</p>
      {state?.ok === false ? (
        <p role="alert" className="w-full rounded-md bg-loss-soft px-3 py-2 text-sm text-loss-foreground">
          {tErrors(state.code)}
        </p>
      ) : null}
    </form>
  );
}
