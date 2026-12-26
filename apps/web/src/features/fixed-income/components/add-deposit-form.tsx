// SPDX-License-Identifier: AGPL-3.0-only
"use client";

import { Button, Card, Input } from "@tego/ui";
import { useLocale, useTranslations } from "next-intl";
import { useActionState, useId, useState } from "react";

import { IssuerField, type IssuerChoices } from "../../products/components/issuer-field";
import { addDepositAction } from "../actions";
import {
  GENERIC_DEPOSIT_DEFAULTS,
  type DepositFormDefaults,
  type DepositProductOption,
} from "../deposit-defaults";
import { DepositTermsFields, Field } from "./deposit-terms-fields";

export { type DepositProductOption } from "../deposit-defaults";

type AddDepositFormProps = {
  readonly accountId: string;
  readonly products: readonly DepositProductOption[];
  readonly currencies: readonly string[];
  readonly defaultCurrency: string;
  readonly today: string;
  readonly issuers: IssuerChoices;
};

const selectClass = "h-10 w-full rounded-md bg-input px-3 text-base text-foreground";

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
  const tForms = useTranslations("forms");
  const locale = useLocale();
  const id = useId();
  const [state, formAction, isPending] = useActionState(addDepositAction, null);
  const [product, setProduct] = useState("");
  const [terms, setTerms] = useState<DepositFormDefaults>(GENERIC_DEPOSIT_DEFAULTS);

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
        <DepositTermsFields terms={terms} onTermsChange={setTerms} initial={{ startDate: today }}>
          <IssuerField choices={issuers} />
        </DepositTermsFields>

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
