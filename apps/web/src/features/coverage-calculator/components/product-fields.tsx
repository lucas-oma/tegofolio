// SPDX-License-Identifier: AGPL-3.0-only
"use client";

import { INSTITUTION_TYPES } from "@tego/core";
import { Button, Card, Input } from "@tego/ui";
import { useTranslations } from "next-intl";
import { type ReactNode } from "react";

import { type CalculatorInstitution } from "../calculator-data";
import { MAX_OWNERS, OTHER_INSTITUTION, parseAmount, type ProductDraft } from "../product-draft";

export type Choice = { readonly value: string; readonly label: string };

type ProductFieldsProps = {
  readonly number: number;
  readonly draft: ProductDraft;
  readonly institutions: readonly CalculatorInstitution[];
  readonly products: readonly Choice[];
  readonly currencies: readonly string[];
  /** Empty when the institution's insurance doesn't use them. */
  readonly ownershipCategories: readonly Choice[];
  readonly formatLocale: string;
  readonly onChange: (change: Partial<ProductDraft>) => void;
  /** Absent when it's the only product. */
  readonly onRemove: (() => void) | undefined;
};

const fieldClass = "flex flex-col gap-1.5";
const labelClass = "text-sm font-medium";
const selectClass = "h-10 w-full rounded-md bg-input px-3 text-base text-foreground";

/** The fields of one product. */
export function ProductFields(props: ProductFieldsProps) {
  const { number, draft, institutions, formatLocale, onChange, onRemove } = props;
  const t = useTranslations("calculator");
  const tTypes = useTranslations("institutionTypes");
  const isOther = draft.institutionId === OTHER_INSTITUTION;
  const hasFailed = institutions.some(
    (institution) => institution.institutionId === draft.institutionId && institution.hasFailed,
  );

  const select = (field: keyof ProductDraft, label: string, choices: readonly Choice[], empty?: string) => (
    <div className={fieldClass}>
      <label htmlFor={`${draft.draftId}-${field}`} className={labelClass}>
        {label}
      </label>
      <select
        id={`${draft.draftId}-${field}`}
        className={selectClass}
        value={draft[field]}
        onChange={(event) => {
          onChange({ [field]: event.target.value });
        }}
      >
        {empty === undefined ? null : <option value="">{empty}</option>}
        {choices.map(({ value, label: text }) => (
          <option key={value} value={value}>
            {text}
          </option>
        ))}
      </select>
    </div>
  );
  const amountField = (field: "amount" | "debt", label: string, hint: string): ReactNode => {
    const isInvalid = parseAmount(draft[field], draft.currency, formatLocale) === "invalid";
    const hintId = `${draft.draftId}-${field}-hint`;
    return (
      <div className={fieldClass}>
        <label htmlFor={`${draft.draftId}-${field}`} className={labelClass}>
          {label}
        </label>
        <Input
          id={`${draft.draftId}-${field}`}
          inputMode="decimal"
          autoComplete="off"
          value={draft[field]}
          aria-invalid={isInvalid}
          aria-describedby={hintId}
          onChange={(event) => {
            onChange({ [field]: event.target.value });
          }}
        />
        <p
          id={hintId}
          className={`text-meta ${isInvalid ? "text-loss-foreground" : "text-muted-foreground"}`}
        >
          {isInvalid ? t("invalidAmount") : hint}
        </p>
      </div>
    );
  };

  return (
    <Card>
      <fieldset className="flex flex-col gap-4">
        <legend className="sr-only">{t("product", { number })}</legend>
        <div aria-hidden className="text-row-title font-semibold">
          {t("product", { number })}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          {institutions.length === 0
            ? null
            : select(
                "institutionId",
                t("institution"),
                [
                  ...institutions.map(({ institutionId, name }) => ({ value: institutionId, label: name })),
                  { value: OTHER_INSTITUTION, label: t("otherInstitution") },
                ],
                t("choose"),
              )}
          {isOther ? (
            <>
              <div className={fieldClass}>
                <label htmlFor={`${draft.draftId}-name`} className={labelClass}>
                  {t("institutionName")}
                </label>
                <Input
                  id={`${draft.draftId}-name`}
                  autoComplete="off"
                  maxLength={100}
                  value={draft.otherName}
                  aria-describedby={`${draft.draftId}-name-hint`}
                  onChange={(event) => {
                    onChange({ otherName: event.target.value });
                  }}
                />
                <p id={`${draft.draftId}-name-hint`} className="text-meta text-muted-foreground">
                  {t("institutionNameHint")}
                </p>
              </div>
              {select(
                "otherType",
                t("institutionType"),
                INSTITUTION_TYPES.map((type) => ({ value: type, label: tTypes(type) })),
              )}
            </>
          ) : null}
          {select("productId", t("productType"), props.products, t("choose"))}
          {amountField("amount", t("amount"), t("amountHint"))}
          {props.currencies.length < 2
            ? null
            : select(
                "currency",
                t("currency"),
                props.currencies.map((currency) => ({ value: currency, label: currency })),
              )}
          {props.ownershipCategories.length === 0
            ? null
            : select("ownershipCategory", t("ownershipCategory"), props.ownershipCategories, t("choose"))}
        </div>
        {hasFailed ? (
          <p className="rounded-md bg-uncovered-soft px-3 py-2 text-sm text-uncovered-foreground">
            {t("failedInstitution")}
          </p>
        ) : null}
        <details>
          <summary className="cursor-pointer text-sm font-medium text-brand-foreground">{t("more")}</summary>
          <div className="mt-3 grid gap-4 sm:grid-cols-2">
            {select(
              "ownerCount",
              t("ownerCount"),
              Array.from({ length: MAX_OWNERS }, (_, index) => ({
                value: String(index + 1),
                label: t("ownerOption", { count: index + 1 }),
              })),
            )}
            {amountField("debt", t("debt"), t("debtHint"))}
          </div>
        </details>
        {onRemove === undefined ? null : (
          <Button
            variant="ghost"
            size="small"
            className="self-start"
            aria-label={t("removeProduct", { number })}
            onClick={onRemove}
          >
            {t("remove")}
          </Button>
        )}
      </fieldset>
    </Card>
  );
}
