// SPDX-License-Identifier: AGPL-3.0-only
"use client";

import { Button, Input } from "@tego/ui";
import { useLocale, useTranslations } from "next-intl";
import { startTransition, useActionState, type SubmitEvent } from "react";

import { type ActionResult } from "../../../server/action-result";
import {
  addContributionAction,
  deleteContributionAction,
  setBirthYearAction,
  setPlanTypeAction,
} from "../actions";
import { MAX_NOTE_LENGTH } from "../contribution-schemas";

const labelClass = "flex min-w-0 flex-col gap-1.5 text-sm font-medium";
const hintClass = "text-meta font-normal text-muted-foreground";
const selectClass = "h-10 w-full rounded-md bg-input px-3 text-base text-foreground";

type Option = { readonly value: string; readonly label: string };

function Options({ options }: { readonly options: readonly Option[] }) {
  return options.map(({ value, label }) => (
    <option key={value} value={value}>
      {label}
    </option>
  ));
}

function ErrorText({
  state,
  invalid,
}: {
  readonly state: ActionResult | null;
  /** What to say when a value doesn't fit, if something more useful than the usual. */
  readonly invalid?: string;
}) {
  const tErrors = useTranslations("errors");
  if (state?.ok !== false) return null;
  return (
    <p role="alert" className="text-sm text-loss-foreground sm:col-span-2">
      {state.code === "invalid_request" && invalid !== undefined ? invalid : tErrors(state.code)}
    </p>
  );
}

/** Sends a form by hand, so that an error doesn't clear it. */
const submitWith = (action: (formData: FormData) => void) => (event: SubmitEvent<HTMLFormElement>) => {
  event.preventDefault();
  const formData = new FormData(event.currentTarget);
  startTransition(() => {
    action(formData);
  });
};

type ContributionFormProps = {
  readonly accounts: readonly Option[];
  readonly members: readonly Option[];
  readonly years: readonly number[];
  readonly year: number;
  readonly today: string;
};

/** Writes down what someone put in an account with a limit. */
export function ContributionForm({ accounts, members, years, year, today }: ContributionFormProps) {
  const t = useTranslations("contributions");
  const tForms = useTranslations("forms");
  const locale = useLocale();
  const [state, action, isPending] = useActionState(addContributionAction, null);
  return (
    <form action={action} onSubmit={submitWith(action)} className="grid gap-5 sm:grid-cols-2">
      <input type="hidden" name="locale" value={locale} />
      <label className={labelClass}>
        {t("account")}
        <select name="accountId" className={selectClass}>
          <Options options={accounts} />
        </select>
      </label>
      <label className={labelClass}>
        {t("member")}
        <select name="householdMemberId" className={selectClass}>
          <Options options={members} />
        </select>
      </label>
      <label className={labelClass}>
        {t("amount")}
        <Input name="amount" inputMode="decimal" required autoComplete="off" />
        <small className={hintClass}>{t("amountHint")}</small>
      </label>
      <label className={labelClass}>
        {t("date")}
        <Input name="contributedOn" type="date" required max={today} defaultValue={today} />
      </label>
      <label className={labelClass}>
        {t("limitYear")}
        <select name="limitYear" defaultValue={String(year)} className={selectClass}>
          <Options options={years.map((value) => ({ value: String(value), label: String(value) }))} />
        </select>
        <small className={hintClass}>{t("limitYearHint")}</small>
      </label>
      <label className={labelClass}>
        {t("note")}
        <Input name="note" maxLength={MAX_NOTE_LENGTH} autoComplete="off" />
      </label>
      <ErrorText state={state} invalid={t("invalid")} />
      <Button type="submit" disabled={isPending} className="sm:justify-self-start">
        {isPending ? tForms("saving") : t("submit")}
      </Button>
    </form>
  );
}

/** Deletes something written down by mistake. */
export function DeleteContributionForm({
  contributionId,
  label,
}: {
  readonly contributionId: string;
  /** Which one, for people who can't see the row. */
  readonly label: string;
}) {
  const t = useTranslations("contributions");
  const [state, action, isPending] = useActionState(deleteContributionAction, null);
  return (
    <form action={action}>
      <input type="hidden" name="contributionId" value={contributionId} />
      <Button type="submit" variant="outline" size="small" disabled={isPending} aria-label={label}>
        {t("delete")}
      </Button>
      <ErrorText state={state} />
    </form>
  );
}

/** Says which kind of plan an account is. */
export function PlanTypeForm({
  accounts,
  planTypes,
}: {
  readonly accounts: readonly Option[];
  readonly planTypes: readonly Option[];
}) {
  const t = useTranslations("contributions");
  const tForms = useTranslations("forms");
  const [state, action, isPending] = useActionState(setPlanTypeAction, null);
  return (
    <form action={action} onSubmit={submitWith(action)} className="grid gap-5 sm:grid-cols-2">
      <label className={labelClass}>
        {t("markAccount")}
        <select name="accountId" className={selectClass}>
          <Options options={accounts} />
        </select>
      </label>
      <label className={labelClass}>
        {t("planType")}
        <select name="planType" className={selectClass}>
          <Options options={planTypes} />
        </select>
      </label>
      <ErrorText state={state} />
      <Button type="submit" variant="outline" disabled={isPending} className="sm:justify-self-start">
        {isPending ? tForms("saving") : t("mark")}
      </Button>
    </form>
  );
}

/** Stops counting an account. */
export function RemovePlanTypeForm({
  accountId,
  label,
}: {
  readonly accountId: string;
  readonly label: string;
}) {
  const t = useTranslations("contributions");
  const [state, action, isPending] = useActionState(setPlanTypeAction, null);
  return (
    <form action={action}>
      <input type="hidden" name="accountId" value={accountId} />
      <Button type="submit" variant="outline" size="small" disabled={isPending} aria-label={label}>
        {t("unmark")}
      </Button>
      <ErrorText state={state} />
    </form>
  );
}

/** The year someone was born. */
export function BirthYearForm({
  memberId,
  name,
  birthYear,
}: {
  readonly memberId: string;
  readonly name: string;
  readonly birthYear: number | undefined;
}) {
  const t = useTranslations("contributions");
  const tForms = useTranslations("forms");
  const [state, action, isPending] = useActionState(setBirthYearAction, null);
  return (
    <form action={action} onSubmit={submitWith(action)} className="flex flex-wrap items-end gap-3">
      <input type="hidden" name="householdMemberId" value={memberId} />
      <label className={`${labelClass} w-48`}>
        {name}
        <Input
          name="birthYear"
          inputMode="numeric"
          maxLength={4}
          autoComplete="off"
          defaultValue={birthYear === undefined ? "" : String(birthYear)}
        />
      </label>
      <Button type="submit" variant="outline" disabled={isPending} aria-label={t("saveBirthYear", { name })}>
        {isPending ? tForms("saving") : t("save")}
      </Button>
      <ErrorText state={state} invalid={t("invalidYear")} />
    </form>
  );
}
