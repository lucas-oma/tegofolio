// SPDX-License-Identifier: AGPL-3.0-only
"use client";

import { COUPON_FREQUENCIES, type CouponFrequency } from "@tego/core";
import { Button, Card, Input } from "@tego/ui";
import { useLocale, useTranslations } from "next-intl";
import { useActionState, useId, useState } from "react";

import { renewDepositAction } from "../rollover-actions";

type RenewDepositFormProps = {
  readonly positionId: string;
  readonly couponFrequency: CouponFrequency;
  /** Prefills for the new capital, formatted in the user's locale. */
  readonly principalWithInterest: string;
  readonly principalOnly: string;
  /** The renewal's start (the matured deposit's payment date), the minimum new maturity. */
  readonly startDate: string;
};

const labelClass = "flex flex-col gap-1.5 text-sm font-medium";
const selectClass = "h-10 w-full rounded-md bg-input px-3 text-base text-foreground";

/** Renews a matured deposit with the conditions on the bank's new receipt (a rollover). */
export function RenewDepositForm(props: RenewDepositFormProps) {
  const t = useTranslations("deposits");
  const tErrors = useTranslations("errors");
  const tForms = useTranslations("forms");
  const locale = useLocale();
  const id = useId();
  const [state, action, isPending] = useActionState(renewDepositAction, null);
  const [reinvest, setReinvest] = useState(true);
  const [principal, setPrincipal] = useState(props.principalWithInterest);

  return (
    <Card>
      <form action={action} className="grid gap-4 sm:grid-cols-2">
        <input type="hidden" name="locale" value={locale} />
        <input type="hidden" name="positionId" value={props.positionId} />
        <div className="flex flex-col gap-1 sm:col-span-2">
          <h2 className="font-serif text-insight font-medium">{t("renew")}</h2>
          <p className="text-meta text-muted-foreground">{t("renewIntro")}</p>
        </div>
        <label className="flex items-center gap-2 text-sm font-medium sm:col-span-2">
          <input
            type="checkbox"
            name="reinvestInterest"
            checked={reinvest}
            onChange={(event) => {
              setReinvest(event.target.checked);
              setPrincipal(event.target.checked ? props.principalWithInterest : props.principalOnly);
            }}
            className="size-4 accent-brand"
          />
          {t("renewReinvest")}
        </label>
        <label className={labelClass} htmlFor={`${id}-principal`}>
          {t("renewPrincipal")}
          <Input
            id={`${id}-principal`}
            name="principalAmount"
            required
            inputMode="decimal"
            value={principal}
            onChange={(event) => {
              setPrincipal(event.target.value);
            }}
          />
          <small className="text-meta font-normal text-muted-foreground">{t("renewPrincipalHint")}</small>
        </label>
        <label className={labelClass} htmlFor={`${id}-rate`}>
          {t("rate")}
          <Input id={`${id}-rate`} name="annualRatePercent" required inputMode="decimal" />
        </label>
        <label className={labelClass} htmlFor={`${id}-maturity`}>
          {t("maturityDate")}
          <Input id={`${id}-maturity`} name="maturityDate" type="date" required min={props.startDate} />
        </label>
        <label className={labelClass} htmlFor={`${id}-frequency`}>
          {t("couponFrequency")}
          <select
            id={`${id}-frequency`}
            name="couponFrequency"
            defaultValue={props.couponFrequency}
            className={selectClass}
          >
            {COUPON_FREQUENCIES.map((value) => (
              <option key={value} value={value}>
                {t(`frequencies.${value}`)}
              </option>
            ))}
          </select>
        </label>
        {state?.ok === false ? (
          <p
            role="alert"
            className="rounded-md bg-loss-soft px-3 py-2 text-sm text-loss-foreground sm:col-span-2"
          >
            {tErrors(state.code)}
          </p>
        ) : null}
        <Button type="submit" disabled={isPending} className="sm:col-span-2">
          {isPending ? tForms("saving") : t("renewSubmit")}
        </Button>
      </form>
    </Card>
  );
}
