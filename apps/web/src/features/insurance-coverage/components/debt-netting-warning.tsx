// SPDX-License-Identifier: AGPL-3.0-only
import { subtractMoney, type Money } from "@tego/core";
import { getLocale, getTranslations } from "next-intl/server";

import { formatMoney } from "../../../i18n/format-money";
import { FORMAT_LOCALE_BY_LOCALE } from "../../../i18n/routing";
import { PrivateValue } from "../../privacy/private-value";
import { type HouseholdCoverageUnit } from "../coverage-service";

/** Both results for a person with debts, while it isn't confirmed that every debt is deducted. */
export async function DebtNettingWarning({ unit }: { readonly unit: HouseholdCoverageUnit }) {
  const other = unit.ifOnlyOverdueNetted;
  if (other === undefined) return null;
  const locale = await getLocale();
  const t = await getTranslations("coverage");
  const amount = (value: Money) => (
    <PrivateValue
      value={formatMoney(value, { locale: FORMAT_LOCALE_BY_LOCALE[locale] })}
      className="font-semibold tabular-nums"
    />
  );
  return (
    <p className="rounded-md bg-uncovered-soft px-3 py-2 text-sm text-uncovered-foreground">
      {t.rich("debtNettingWarning", {
        uncovered: () => amount(unit.uncovered),
        other: () => amount(other.uncovered),
        owed: () => amount(subtractMoney(unit.netted, other.netted)),
      })}
    </p>
  );
}
