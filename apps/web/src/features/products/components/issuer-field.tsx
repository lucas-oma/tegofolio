// SPDX-License-Identifier: AGPL-3.0-only
"use client";

import { useTranslations } from "next-intl";
import { useId, useState } from "react";

import { OtherInstitutionFields } from "../../institutions/components/other-institution-fields";
import { type InstitutionChoices } from "../../institutions/institution-options";

/** The institutions to choose from, and the account's own (`null` for cash at home). */
export type IssuerChoices = InstitutionChoices & { readonly accountInstitutionName: string | null };

type IssuerFieldProps = {
  readonly choices: IssuerChoices;
  readonly issuerInstitutionId?: string | null;
};

/** Who owes a deposit or bond: by default the account's institution, or another one that issued it. */
export function IssuerField({ choices, issuerInstitutionId = null }: IssuerFieldProps) {
  const t = useTranslations();
  const id = useId();
  const [chosen, setChosen] = useState(issuerInstitutionId ?? "");
  return (
    <div className="flex flex-col gap-3 sm:col-span-2">
      <div className="flex flex-col gap-1.5 text-sm font-medium">
        <label htmlFor={id}>{t("products.issuer")}</label>
        <select
          id={id}
          name="issuerInstitutionId"
          aria-describedby={`${id}-hint`}
          value={chosen}
          onChange={(event) => {
            setChosen(event.target.value);
          }}
          className="h-10 w-full rounded-md bg-input px-3 text-base text-foreground"
        >
          <option value="">
            {choices.accountInstitutionName === null
              ? t("products.noIssuer")
              : t("products.sameIssuer", { institution: choices.accountInstitutionName })}
          </option>
          {choices.institutions.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
          <option value="other">{t("accounts.new.otherInstitutionOption")}</option>
        </select>
        <small id={`${id}-hint`} className="text-meta font-normal text-muted-foreground">
          {t("products.issuerHint")}
        </small>
      </div>
      {chosen === "other" ? (
        <OtherInstitutionFields
          institutionTypes={choices.institutionTypes}
          jurisdictions={choices.jurisdictions}
        />
      ) : null}
    </div>
  );
}
