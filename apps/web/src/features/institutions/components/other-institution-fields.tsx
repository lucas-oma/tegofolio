// SPDX-License-Identifier: AGPL-3.0-only
"use client";

import { useTranslations } from "next-intl";
import { useId, useState } from "react";

import { type InstitutionChoices } from "../institution-choices";
import { InstitutionNameField } from "./institution-name-field";

const selectClass = "h-10 w-full rounded-md bg-input px-3 text-base text-foreground";

/** Country, name and type of an institution that isn't on the list (read by `readInstitutionFromForm`). */
export function OtherInstitutionFields({
  institutionTypes,
  jurisdictions,
}: Pick<InstitutionChoices, "institutionTypes" | "jurisdictions">) {
  const t = useTranslations("accounts.new");
  const id = useId();
  const [jurisdictionCode, setJurisdictionCode] = useState(jurisdictions[0]?.value ?? "");
  const [name, setName] = useState("");
  const [type, setType] = useState(institutionTypes[0]?.value ?? "");
  return (
    <div className="flex flex-col gap-4 rounded-lg bg-surface p-4">
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${id}-otherJurisdiction`} className="text-sm font-medium">
          {t("country")}
        </label>
        <select
          id={`${id}-otherJurisdiction`}
          name="otherJurisdiction"
          required
          value={jurisdictionCode}
          onChange={(event) => {
            setJurisdictionCode(event.target.value);
          }}
          className={selectClass}
        >
          {jurisdictions.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </div>
      <InstitutionNameField
        jurisdictionCode={jurisdictionCode}
        label={t("otherName")}
        name="otherName"
        isRequired
        value={name}
        onChange={setName}
        onChoose={(choice) => {
          setName(choice.name);
          setType(choice.type);
        }}
      />
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${id}-otherType`} className="text-sm font-medium">
          {t("otherType")}
        </label>
        <select
          id={`${id}-otherType`}
          name="otherType"
          required
          value={type}
          onChange={(event) => {
            setType(event.target.value);
          }}
          className={selectClass}
        >
          {institutionTypes.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}
