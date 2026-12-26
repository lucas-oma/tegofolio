// SPDX-License-Identifier: AGPL-3.0-only
"use client";

import {
  BUSINESS_DAY_CONVENTIONS,
  COMPOUNDING_METHODS,
  COUPON_FREQUENCIES,
  DAY_COUNT_CONVENTIONS,
  EARLY_REDEMPTION_RULE_TYPES,
} from "@tego/core";
import { Input } from "@tego/ui";
import { useTranslations } from "next-intl";
import { useId, type ReactNode } from "react";

import { type GlossaryKey } from "../../../components/glossary/glossary-term";
import { GlossaryTermClient } from "../../../components/glossary/glossary-term-client";
import { type DepositFormDefaults } from "../deposit-defaults";

const labelClass = "flex flex-col gap-1.5 text-sm font-medium";
const selectClass = "h-10 w-full rounded-md bg-input px-3 text-base text-foreground";

/**
 * A labeled field. When the label is a technical term, the visible label is its glossary hint (a button
 * with its own name, so it can't sit inside `<label>`), and a screen-reader-only `<label>` names the control.
 */
export function Field({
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

type DepositTermsFieldsProps = {
  /** The terms chosen from lists, and the penalty. */
  readonly terms: DepositFormDefaults;
  readonly onTermsChange: (terms: DepositFormDefaults) => void;
  /** Prefills, with numbers as the user writes them. */
  readonly initial: {
    readonly principal?: string;
    readonly annualRatePercent?: string;
    readonly startDate: string;
    readonly maturityDate?: string;
  };
  readonly isStartFixed?: boolean;
  /** Shown between the simple fields and the advanced ones. */
  readonly children?: ReactNode;
};

/** A deposit's terms: simple fields first, the technical ones under "advanced conditions" (ADR-0021). */
export function DepositTermsFields({
  terms,
  onTermsChange,
  initial,
  isStartFixed = false,
  children,
}: DepositTermsFieldsProps) {
  const t = useTranslations("deposits");
  const tGlossary = useTranslations("glossary");
  const id = useId();
  const fieldId = (name: string) => `${id}-${name}`;
  const update = <Key extends keyof DepositFormDefaults>(key: Key, value: DepositFormDefaults[Key]) => {
    onTermsChange({ ...terms, [key]: value });
  };
  return (
    <>
      <Field id={fieldId("principal")} label={t("principal")}>
        <Input
          id={fieldId("principal")}
          name="principalAmount"
          required
          inputMode="decimal"
          defaultValue={initial.principal}
        />
      </Field>
      <Field id={fieldId("rate")} label={t("rate")}>
        <Input
          id={fieldId("rate")}
          name="annualRatePercent"
          required
          inputMode="decimal"
          defaultValue={initial.annualRatePercent}
        />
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
        <Input
          id={fieldId("start")}
          name="startDate"
          type="date"
          required
          defaultValue={initial.startDate}
          readOnly={isStartFixed}
        />
      </Field>
      <Field id={fieldId("maturity")} label={t("maturityDate")}>
        <Input
          id={fieldId("maturity")}
          name="maturityDate"
          type="date"
          required
          defaultValue={initial.maturityDate}
        />
      </Field>

      {children}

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
    </>
  );
}
