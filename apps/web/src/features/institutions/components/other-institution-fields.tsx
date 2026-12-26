// SPDX-License-Identifier: AGPL-3.0-only
"use client";

import { Input } from "@tego/ui";
import { useTranslations } from "next-intl";

import { type InstitutionChoices } from "../institution-options";

const labelClass = "flex flex-col gap-1.5 text-sm font-medium";
const selectClass = "h-10 w-full rounded-md bg-input px-3 text-base text-foreground";

/** Name, type and country of an institution that isn't on the list (read by `readInstitutionFromForm`). */
export function OtherInstitutionFields({
  institutionTypes,
  jurisdictions,
}: Pick<InstitutionChoices, "institutionTypes" | "jurisdictions">) {
  const t = useTranslations("accounts.new");
  return (
    <div className="flex flex-col gap-4 rounded-lg bg-surface p-4">
      <label className={labelClass}>
        {t("otherName")}
        <Input name="otherName" required minLength={2} />
      </label>
      <label className={labelClass}>
        {t("otherType")}
        <select name="otherType" required className={selectClass}>
          {institutionTypes.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
      <label className={labelClass}>
        {t("country")}
        <select name="otherJurisdiction" required className={selectClass}>
          {jurisdictions.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}
