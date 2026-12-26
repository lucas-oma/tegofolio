// SPDX-License-Identifier: AGPL-3.0-only
"use client";

import { Button } from "@tego/ui";
import { useTranslations } from "next-intl";
import { useActionState } from "react";

import { FormError } from "../../../components/forms/form-error";
import { setProductCountryAction } from "../actions";

type CountryFormProps = {
  readonly positionId: string;
  readonly countryCode: string | null;
  readonly countries: readonly { readonly value: string; readonly label: string }[];
};

/** Chooses the country a product is counted under when dividing what the household owns. */
export function CountryForm({ positionId, countryCode, countries }: CountryFormProps) {
  const t = useTranslations("products");
  const tForms = useTranslations("forms");
  const [state, action, isPending] = useActionState(setProductCountryAction, null);
  return (
    <form action={action} className="flex flex-wrap items-end gap-3">
      <input type="hidden" name="positionId" value={positionId} />
      <label className="flex min-w-48 flex-1 flex-col gap-1.5 text-sm font-medium">
        {t("country")}
        <select
          key={countryCode}
          name="countryCode"
          defaultValue={countryCode ?? ""}
          className="h-10 w-full rounded-md bg-input px-3 text-base text-foreground"
        >
          <option value="">{t("noCountry")}</option>
          {countries.map(({ value, label }) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
        <span className="text-meta font-normal text-muted-foreground">{t("countryHint")}</span>
      </label>
      <Button type="submit" variant="outline" disabled={isPending}>
        {isPending ? tForms("saving") : t("saveCountry")}
      </Button>
      <FormError state={state} className="w-full" />
    </form>
  );
}
