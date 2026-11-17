// SPDX-License-Identifier: AGPL-3.0-only
"use client";

import { Button, Card, Input } from "@tego/ui";
import { useLocale, useTranslations } from "next-intl";
import { useActionState, useEffect, useState } from "react";

import { useRouter } from "../../../i18n/navigation";
import { createAccountAction } from "../actions";

export type Option = { readonly value: string; readonly label: string };

type NewAccountFormProps = {
  readonly institutions: readonly Option[];
  readonly institutionTypes: readonly Option[];
  readonly accountKinds: readonly Option[];
  readonly jurisdictions: readonly Option[];
};

const labelClass = "flex flex-col gap-1.5 text-sm font-medium";
const selectClass = "h-10 w-full rounded-md bg-input px-3 text-base text-foreground";

/** Opens an account at an official institution, a new private one, or none (cash at home). */
export function NewAccountForm({
  institutions,
  institutionTypes,
  accountKinds,
  jurisdictions,
}: NewAccountFormProps) {
  const t = useTranslations();
  const locale = useLocale();
  const router = useRouter();
  const [state, formAction, isPending] = useActionState(createAccountAction, null);
  const [institutionId, setInstitutionId] = useState("");

  useEffect(() => {
    if (state?.ok === true && state.accountId !== undefined) router.push(`/accounts/${state.accountId}`);
  }, [state, router]);

  return (
    <Card className="mx-auto w-full max-w-lg">
      <form action={formAction} className="flex flex-col gap-5">
        <input type="hidden" name="locale" value={locale} />
        <h1 className="font-serif text-page-title font-bold">{t("accounts.new.title")}</h1>
        <label className={labelClass}>
          {t("accounts.new.institution")}
          <select
            name="institutionId"
            required
            value={institutionId}
            onChange={(event) => {
              setInstitutionId(event.target.value);
            }}
            className={selectClass}
          >
            <option value="" disabled>
              {t("accounts.new.institutionPlaceholder")}
            </option>
            {institutions.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
            <option value="other">{t("accounts.new.otherInstitutionOption")}</option>
            <option value="none">{t("accounts.new.noInstitutionOption")}</option>
          </select>
        </label>

        {institutionId === "other" ? (
          <div className="flex flex-col gap-4 rounded-lg bg-surface p-4">
            <label className={labelClass}>
              {t("accounts.new.otherName")}
              <Input name="otherName" required minLength={2} />
            </label>
            <label className={labelClass}>
              {t("accounts.new.otherType")}
              <select name="otherType" required className={selectClass}>
                {institutionTypes.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
            <label className={labelClass}>
              {t("accounts.new.country")}
              <select name="otherJurisdiction" required className={selectClass}>
                {jurisdictions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
        ) : null}

        <label className={labelClass}>
          {t("accounts.new.name")}
          <Input name="name" required placeholder={t("accounts.new.namePlaceholder")} />
        </label>
        <label className={labelClass}>
          {t("accounts.new.kind")}
          <select name="kind" required className={selectClass} defaultValue="bank">
            {accountKinds.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>

        {state?.ok === false ? (
          <p role="alert" className="rounded-md bg-loss-soft px-3 py-2 text-sm text-loss-foreground">
            {t(`errors.${state.code}`)}
          </p>
        ) : null}
        <Button type="submit" disabled={isPending} className="w-full">
          {isPending ? t("auth.pending") : t("accounts.new.submit")}
        </Button>
      </form>
    </Card>
  );
}
