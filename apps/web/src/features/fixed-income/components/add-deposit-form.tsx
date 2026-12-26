// SPDX-License-Identifier: AGPL-3.0-only
"use client";

import {
  BUSINESS_DAY_CONVENTIONS,
  COMPOUNDING_METHODS,
  COUPON_FREQUENCIES,
  DAY_COUNT_CONVENTIONS,
  EARLY_REDEMPTION_RULE_TYPES,
} from "@tego/core";
import { Button, Card, Input } from "@tego/ui";
import { useLocale, useTranslations } from "next-intl";
import { useActionState, useId, useState, type ReactNode } from "react";

import { type GlossaryKey } from "../../../components/glossary/glossary-term";
import { GlossaryTermClient } from "../../../components/glossary/glossary-term-client";
import { IssuerField, type IssuerChoices } from "../../products/components/issuer-field";
import { addDepositAction } from "../actions";
import {
  GENERIC_DEPOSIT_DEFAULTS,
  type DepositFormDefaults,
  type DepositProductOption,
} from "../deposit-defaults";

export { type DepositProductOption } from "../deposit-defaults";

type AddDepositFormProps = {
  readonly accountId: string;
  readonly products: readonly DepositProductOption[];
  readonly currencies: readonly string[];
  readonly defaultCurrency: string;
  readonly today: string;
  readonly issuers: IssuerChoices;
};

const labelClass = "flex flex-col gap-1.5 text-sm font-medium";
const selectClass = "h-10 w-full rounded-md bg-input px-3 text-base text-foreground";

/**
 * A labeled field. When the label is a technical term, the visible label is its glossary hint (a button
 * with its own name, so it can't sit inside `<label>`), and a screen-reader-only `<label>` names the control.
 */
function Field({
  id,
  label,
  glossary,
  children,
}: {
  readonly id: string;
  readonly label: string;
  readonly glossary?: GlossaryKey;
  readonly children: ReactNode;
}) {
  return (
    <div className={labelClass}>
      {glossary === undefined ? (
        <label htmlFor={id}>{label}</label>
      ) : (
        <span>
          <label htmlFor={id} className="sr-only">
            {label}
          </label>
          <GlossaryTermClient termKey={glossary} />
        </span>
      )}
      {children}
    </div>
  );
}

/**
 * Adds a deposit or bond with its terms. Simple fields first; the technical ones are prefilled from the
 * product's pack defaults under "advanced conditions" (ADR-0021) and can be changed to match the certificate.
 */
export function AddDepositForm({
  accountId,
  products,
  currencies,
  defaultCurrency,
  today,
  issuers,
}: AddDepositFormProps) {
  const t = useTranslations("deposits");
  const tErrors = useTranslations("errors");
  const tGlossary = useTranslations("glossary");
  const tForms = useTranslations("forms");
  const locale = useLocale();
  const id = useId();
  const [state, formAction, isPending] = useActionState(addDepositAction, null);
  const [product, setProduct] = useState("");
  const [terms, setTerms] = useState<DepositFormDefaults>(GENERIC_DEPOSIT_DEFAULTS);

  const update = <Key extends keyof DepositFormDefaults>(key: Key, value: DepositFormDefaults[Key]) => {
    setTerms((previous) => ({ ...previous, [key]: value }));
  };
  const chooseProduct = (value: string) => {
    setProduct(value);
    setTerms(products.find((option) => option.value === value)?.defaults ?? GENERIC_DEPOSIT_DEFAULTS);
  };

  const local = products.filter(({ group }) => group === "local");
  const generic = products.filter(({ group }) => group === "generic");
  const fieldId = (name: string) => `${id}-${name}`;

  return (
    <Card>
      <form action={formAction} className="grid gap-4 sm:grid-cols-2">
        <input type="hidden" name="locale" value={locale} />
        <input type="hidden" name="accountId" value={accountId} />
        <div className="flex flex-col gap-1 sm:col-span-2">
          <h2 className="font-serif text-insight font-medium">{t("add")}</h2>
          <p className="text-meta text-muted-foreground">{t("intro")}</p>
        </div>

        <Field id={fieldId("product")} label={t("product")}>
          <select
            id={fieldId("product")}
            name="product"
            required
            value={product}
            onChange={(event) => {
              chooseProduct(event.target.value);
            }}
            className={selectClass}
          >
            <option value="" disabled>
              {t("productPlaceholder")}
            </option>
            {local.length > 0 ? (
              <optgroup label={t("product")}>
                {local.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </optgroup>
            ) : null}
            {generic.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </Field>
        <Field id={fieldId("name")} label={t("name")}>
          <Input id={fieldId("name")} name="name" required placeholder={t("namePlaceholder")} />
        </Field>
        <Field id={fieldId("currency")} label={t("currency")}>
          <select
            id={fieldId("currency")}
            name="currency"
            required
            defaultValue={defaultCurrency}
            className={selectClass}
          >
            {currencies.map((currency) => (
              <option key={currency} value={currency}>
                {currency}
              </option>
            ))}
          </select>
        </Field>
        <Field id={fieldId("principal")} label={t("principal")}>
          <Input id={fieldId("principal")} name="principalAmount" required inputMode="decimal" />
        </Field>
        <Field id={fieldId("rate")} label={t("rate")}>
          <Input id={fieldId("rate")} name="annualRatePercent" required inputMode="decimal" />
        </Field>
        <Field id={fieldId("frequency")} label={t("couponFrequency")}>
          <select
            id={fieldId("frequency")}
            name="couponFrequency"
            value={terms.couponFrequency}
            onChange={(event) => {
              const value = COUPON_FREQUENCIES.find((option) => option === event.target.value);
              if (value !== undefined) update("couponFrequency", value);
            }}
            className={selectClass}
          >
            {COUPON_FREQUENCIES.map((value) => (
              <option key={value} value={value}>
                {t(`frequencies.${value}`)}
              </option>
            ))}
          </select>
        </Field>
        <Field id={fieldId("start")} label={t("startDate")}>
          <Input id={fieldId("start")} name="startDate" type="date" required defaultValue={today} />
        </Field>
        <Field id={fieldId("maturity")} label={t("maturityDate")}>
          <Input id={fieldId("maturity")} name="maturityDate" type="date" required />
        </Field>

        <IssuerField choices={issuers} />

        <details className="rounded-lg bg-surface p-4 sm:col-span-2">
          <summary className="cursor-pointer text-sm font-semibold">{t("advanced")}</summary>
          <p className="mt-2 text-meta text-muted-foreground">{t("advancedHint")}</p>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <Field id={fieldId("dayCount")} label={tGlossary("dayCount.term")} glossary="dayCount">
              <select
                id={fieldId("dayCount")}
                name="dayCount"
                value={terms.dayCount}
                onChange={(event) => {
                  const value = DAY_COUNT_CONVENTIONS.find((option) => option === event.target.value);
                  if (value !== undefined) update("dayCount", value);
                }}
                className={selectClass}
              >
                {DAY_COUNT_CONVENTIONS.map((value) => (
                  <option key={value} value={value}>
                    {t(`dayCounts.${value}`)}
                  </option>
                ))}
              </select>
            </Field>
            <Field id={fieldId("businessDay")} label={t("businessDayConventionLabel")}>
              <select
                id={fieldId("businessDay")}
                name="businessDayConvention"
                value={terms.businessDayConvention}
                onChange={(event) => {
                  const value = BUSINESS_DAY_CONVENTIONS.find((option) => option === event.target.value);
                  if (value !== undefined) update("businessDayConvention", value);
                }}
                className={selectClass}
              >
                {BUSINESS_DAY_CONVENTIONS.map((value) => (
                  <option key={value} value={value}>
                    {t(`businessDayConventions.${value}`)}
                  </option>
                ))}
              </select>
            </Field>
            <Field id={fieldId("compounding")} label={tGlossary("compounding.term")} glossary="compounding">
              <select
                id={fieldId("compounding")}
                name="compounding"
                value={terms.compounding}
                onChange={(event) => {
                  const value = COMPOUNDING_METHODS.find((option) => option === event.target.value);
                  if (value !== undefined) update("compounding", value);
                }}
                className={selectClass}
              >
                {COMPOUNDING_METHODS.map((value) => (
                  <option key={value} value={value}>
                    {t(`compoundingMethods.${value}`)}
                  </option>
                ))}
              </select>
            </Field>
            <Field id={fieldId("early")} label={tGlossary("earlyRedemption.term")} glossary="earlyRedemption">
              <select
                id={fieldId("early")}
                name="earlyRedemptionType"
                value={terms.earlyRedemptionType}
                onChange={(event) => {
                  const value = EARLY_REDEMPTION_RULE_TYPES.find((option) => option === event.target.value);
                  if (value !== undefined) update("earlyRedemptionType", value);
                }}
                className={selectClass}
              >
                {EARLY_REDEMPTION_RULE_TYPES.map((value) => (
                  <option key={value} value={value}>
                    {t(`earlyRedemptionRules.${value}`)}
                  </option>
                ))}
              </select>
            </Field>
            {terms.earlyRedemptionType === "forfeit_interest_days" ? (
              <Field id={fieldId("penaltyDays")} label={t("penaltyDays")}>
                <Input
                  id={fieldId("penaltyDays")}
                  name="penaltyDays"
                  required
                  inputMode="numeric"
                  value={terms.penaltyDays}
                  onChange={(event) => {
                    update("penaltyDays", event.target.value);
                  }}
                />
              </Field>
            ) : null}
            {terms.earlyRedemptionType === "reduced_rate" ? (
              <Field id={fieldId("penaltyRate")} label={t("penaltyRate")}>
                <Input
                  id={fieldId("penaltyRate")}
                  name="penaltyRatePercent"
                  required
                  inputMode="decimal"
                  value={terms.penaltyRatePercent}
                  onChange={(event) => {
                    update("penaltyRatePercent", event.target.value);
                  }}
                />
              </Field>
            ) : null}
            {terms.earlyRedemptionType === "forfeit_accrued_fraction" ? (
              <Field id={fieldId("penaltyFraction")} label={t("penaltyFraction")}>
                <Input
                  id={fieldId("penaltyFraction")}
                  name="penaltyFractionPercent"
                  required
                  inputMode="decimal"
                  value={terms.penaltyFractionPercent}
                  onChange={(event) => {
                    update("penaltyFractionPercent", event.target.value);
                  }}
                />
              </Field>
            ) : null}
          </div>
        </details>

        {state?.ok === false ? (
          <p
            role="alert"
            className="rounded-md bg-loss-soft px-3 py-2 text-sm text-loss-foreground sm:col-span-2"
          >
            {tErrors(state.code)}
          </p>
        ) : null}
        <Button type="submit" disabled={isPending} className="sm:col-span-2">
          {isPending ? tForms("saving") : t("submit")}
        </Button>
      </form>
    </Card>
  );
}
