// SPDX-License-Identifier: AGPL-3.0-only
"use client";

import { type InstrumentType } from "@tego/core";
import { Button, Input } from "@tego/ui";
import { useLocale, useTranslations } from "next-intl";
import { startTransition, useActionState, useState, type SubmitEvent } from "react";

import { saveOwnCoverageAction } from "../actions";
import { OWN_COVERAGE_SCOPES, type OwnCoverageOptions } from "../own-coverage-schemas";

const labelClass = "flex flex-col gap-1.5 text-sm font-medium";
const checkClass = "flex items-center gap-2 text-sm";
const hintClass = "text-meta font-normal text-muted-foreground";
const selectClass = "h-10 w-full rounded-md bg-input px-3 text-base text-foreground";

/** What the form starts with. Numbers are already written in the person's language. */
export type OwnCoverageFormValues = {
  readonly ownCoverageId: string | undefined;
  readonly name: string;
  /** An institution's id, `other` for someone by name, or empty. */
  readonly guarantor: string;
  readonly guarantorName: string;
  readonly currency: string;
  readonly limit: string;
  readonly isUnlimited: boolean;
  readonly coveredPercent: string;
  readonly scope: string;
  readonly coversInterest: boolean;
  readonly instrumentTypes: readonly InstrumentType[];
  readonly effectiveFrom: string;
  readonly effectiveTo: string;
  readonly note: string;
  readonly institutionIds: readonly string[];
  readonly accountIds: readonly string[];
};

type OwnCoverageFormProps = {
  readonly initial: OwnCoverageFormValues;
  readonly options: OwnCoverageOptions;
  readonly currencies: readonly string[];
  readonly products: readonly { readonly type: InstrumentType; readonly label: string }[];
};

/** Adds or corrects coverage the household defines (ADR-0030 §2). */
export function OwnCoverageForm({ initial, options, currencies, products }: OwnCoverageFormProps) {
  const t = useTranslations("ownCoverage");
  const tErrors = useTranslations("errors");
  const tForms = useTranslations("forms");
  const locale = useLocale();
  const [state, action, isPending] = useActionState(saveOwnCoverageAction, null);
  const [guarantor, setGuarantor] = useState(initial.guarantor);
  const [isUnlimited, setIsUnlimited] = useState(initial.isUnlimited);
  // Sent by hand so that an error doesn't clear a long form.
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    startTransition(() => {
      action(formData);
    });
  };
  return (
    <form action={action} onSubmit={submit} className="grid gap-5 sm:grid-cols-2">
      <input type="hidden" name="locale" value={locale} />
      {initial.ownCoverageId === undefined ? null : (
        <input type="hidden" name="ownCoverageId" value={initial.ownCoverageId} />
      )}
      <label className={`${labelClass} sm:col-span-2`}>
        {t("name")}
        <Input
          name="name"
          required
          maxLength={120}
          defaultValue={initial.name}
          placeholder={t("namePlaceholder")}
        />
      </label>
      <label className={labelClass}>
        {t("guarantor")}
        <select
          name="guarantor"
          value={guarantor}
          onChange={(event) => {
            setGuarantor(event.target.value);
          }}
          className={selectClass}
        >
          <option value="">{t("guarantorNone")}</option>
          {options.institutions.map(({ institutionId, name }) => (
            <option key={institutionId} value={institutionId}>
              {name}
            </option>
          ))}
          <option value="other">{t("guarantorOther")}</option>
        </select>
      </label>
      {guarantor === "other" ? (
        <label className={labelClass}>
          {t("guarantorName")}
          <Input name="guarantorName" required maxLength={120} defaultValue={initial.guarantorName} />
        </label>
      ) : (
        <span className="hidden sm:block" />
      )}
      <label className={labelClass}>
        {t("currency")}
        <select name="currency" defaultValue={initial.currency} className={selectClass}>
          {currencies.map((currency) => (
            <option key={currency} value={currency}>
              {currency}
            </option>
          ))}
        </select>
      </label>
      <div className="flex flex-col gap-2">
        <label className={labelClass}>
          {t("limit")}
          <Input
            name="limit"
            inputMode="decimal"
            required={!isUnlimited}
            disabled={isUnlimited}
            defaultValue={initial.limit}
          />
          <small className={hintClass}>{t("limitHint")}</small>
        </label>
        <label className={checkClass}>
          <input
            type="checkbox"
            name="isUnlimited"
            checked={isUnlimited}
            onChange={(event) => {
              setIsUnlimited(event.target.checked);
            }}
          />
          {t("unlimited")}
        </label>
      </div>
      <label className={labelClass}>
        {t("scope")}
        <select name="scope" defaultValue={initial.scope} className={selectClass}>
          {OWN_COVERAGE_SCOPES.map((scope) => (
            <option key={scope} value={scope}>
              {t(`scopes.${scope}`)}
            </option>
          ))}
        </select>
      </label>
      <label className={labelClass}>
        {t("percent")}
        <Input name="coveredPercent" inputMode="decimal" required defaultValue={initial.coveredPercent} />
        <small className={hintClass}>{t("percentHint")}</small>
      </label>
      <label className={`${checkClass} sm:col-span-2`}>
        <input type="checkbox" name="coversInterest" defaultChecked={initial.coversInterest} />
        {t("coversInterest")}
      </label>
      <fieldset className="flex flex-col gap-2 sm:col-span-2">
        <legend className="mb-2 text-sm font-medium">{t("products")}</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {products.map(({ type, label }) => (
            <label key={type} className={checkClass}>
              <input
                type="checkbox"
                name="instrumentType"
                value={type}
                defaultChecked={initial.instrumentTypes.includes(type)}
              />
              {label}
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset className="flex flex-col gap-3 sm:col-span-2">
        <legend className="mb-2 text-sm font-medium">{t("places")}</legend>
        <span className={hintClass}>{t("institutions")}</span>
        {options.institutions.map(({ institutionId, name }) => (
          <label key={institutionId} className={checkClass}>
            <input
              type="checkbox"
              name="institutionId"
              value={institutionId}
              defaultChecked={initial.institutionIds.includes(institutionId)}
            />
            {name}
          </label>
        ))}
        <span className={hintClass}>{t("accounts")}</span>
        {options.accounts.map(({ accountId, name, institutionName }) => (
          <label key={accountId} className={checkClass}>
            <input
              type="checkbox"
              name="accountId"
              value={accountId}
              defaultChecked={initial.accountIds.includes(accountId)}
            />
            {t("accountAt", { account: name, institution: institutionName })}
          </label>
        ))}
      </fieldset>
      <label className={labelClass}>
        {t("from")}
        <Input name="effectiveFrom" type="date" required defaultValue={initial.effectiveFrom} />
      </label>
      <label className={labelClass}>
        {t("until")}
        <Input name="effectiveTo" type="date" defaultValue={initial.effectiveTo} />
      </label>
      <label className={`${labelClass} sm:col-span-2`}>
        {t("note")}
        <Input name="note" maxLength={500} defaultValue={initial.note} />
        <small className={hintClass}>{t("noteHint")}</small>
      </label>
      {state?.ok === false ? (
        <p
          role="alert"
          className="rounded-md bg-loss-soft px-3 py-2 text-sm text-loss-foreground sm:col-span-2"
        >
          {tErrors(state.code)}
        </p>
      ) : null}
      <Button type="submit" disabled={isPending} className="sm:justify-self-start">
        {isPending ? tForms("saving") : t("submit")}
      </Button>
    </form>
  );
}
