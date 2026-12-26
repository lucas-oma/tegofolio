// SPDX-License-Identifier: AGPL-3.0-only
"use client";

import { createExchangeRate, parseCurrencyCode, type ExchangeRate, type IsoDate } from "@tego/core";
import { parseInsuranceRules } from "@tego/jurisdictions-schema";
import { SegmentedControl, type SegmentedControlOption } from "@tego/ui";
import { useTranslations } from "next-intl";
import { useMemo, useState } from "react";

import { type CalculatorData, type CalculatorRate } from "../calculator-data";
import { CountryCalculator } from "./country-calculator";

type CoverageCalculatorProps = {
  readonly data: CalculatorData;
  /** Enabled countries, with their names in the page's language. */
  readonly countries: readonly SegmentedControlOption[];
  readonly asOf: IsoDate;
};

/** The whole calculator. Everything typed stays in this component's memory: no requests, no storage. */
export function CoverageCalculator({ data, countries, asOf }: CoverageCalculatorProps) {
  const t = useTranslations("calculator");
  const [only, ...others] = countries;
  const [country, setCountry] = useState(others.length === 0 ? (only?.value ?? "") : "");
  const rules = useMemo(() => parseInsuranceRules(data.rules), [data.rules]);
  const rates = useMemo(() => toExchangeRates(data.rates), [data.rates]);
  const institutions = useMemo(
    () => data.institutions.filter(({ jurisdiction }) => jurisdiction === country),
    [data.institutions, country],
  );
  return (
    <div className="flex flex-col gap-6">
      {others.length === 0 ? null : (
        <div className="flex flex-col items-start gap-2">
          <h2 className="text-sm font-medium">{t("country")}</h2>
          <SegmentedControl
            label={t("country")}
            options={countries}
            value={country}
            onValueChange={setCountry}
          />
        </div>
      )}
      {country === "" ? null : (
        <CountryCalculator
          key={country}
          jurisdictionCode={country}
          rules={rules}
          institutions={institutions}
          rates={rates}
          asOf={asOf}
        />
      )}
    </div>
  );
}

function toExchangeRates(rates: readonly CalculatorRate[]): ReadonlyMap<ExchangeRate, CalculatorRate> {
  return new Map(
    rates.flatMap((rate): [ExchangeRate, CalculatorRate][] => {
      const base = parseCurrencyCode(rate.base);
      const quote = parseCurrencyCode(rate.quote);
      return base.ok && quote.ok ? [[createExchangeRate(base.value, quote.value, rate.rate), rate]] : [];
    }),
  );
}
