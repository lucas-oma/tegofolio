// SPDX-License-Identifier: AGPL-3.0-only
"use client";

import { SegmentedControl } from "@tego/ui";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { AddBalanceForm, type ProductOption } from "../../balances/components/add-balance-form";
import { AddDebtForm } from "../../balances/components/add-debt-form";
import { AddDepositForm, type DepositProductOption } from "../../fixed-income/components/add-deposit-form";
import { AddInvestmentForm } from "../../investments/components/add-investment-form";
import { type IssuerChoices } from "./issuer-field";

type AddProductPanelProps = {
  readonly accountId: string;
  readonly depositProducts: readonly DepositProductOption[];
  readonly balanceProducts: readonly ProductOption[];
  readonly investmentProducts: readonly ProductOption[];
  readonly currencies: readonly string[];
  readonly defaultCurrency: string;
  readonly today: string;
  readonly issuers: IssuerChoices;
};

/** Adds a product with its full terms (payments are calculated), in units, or just its balance, or a debt. */
export function AddProductPanel(props: AddProductPanelProps) {
  const t = useTranslations("deposits");
  const [mode, setMode] = useState("terms");
  const shared = {
    accountId: props.accountId,
    currencies: props.currencies,
    defaultCurrency: props.defaultCurrency,
    today: props.today,
  };
  return (
    <div className="flex flex-col gap-4">
      <SegmentedControl
        label={t("modeLabel")}
        value={mode}
        onValueChange={setMode}
        options={[
          { value: "terms", label: t("modeTerms") },
          { value: "units", label: t("modeUnits") },
          { value: "balance", label: t("modeBalance") },
          { value: "debt", label: t("modeDebt") },
        ]}
        className="self-start"
      />
      {mode === "terms" ? (
        <AddDepositForm {...shared} products={props.depositProducts} issuers={props.issuers} />
      ) : mode === "units" ? (
        <AddInvestmentForm {...shared} products={props.investmentProducts} />
      ) : mode === "debt" ? (
        <AddDebtForm {...shared} />
      ) : (
        <AddBalanceForm {...shared} products={props.balanceProducts} issuers={props.issuers} />
      )}
    </div>
  );
}
