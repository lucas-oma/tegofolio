// SPDX-License-Identifier: AGPL-3.0-only
import { type CurrencyCode, type IsoDate } from "@tego/core";
import { getLocale, getTranslations } from "next-intl/server";

import { formatPercent } from "../../i18n/format-percent";
import { formatYearMonth } from "../../i18n/format-year-month";
import { FORMAT_LOCALE_BY_LOCALE } from "../../i18n/routing";
import { findRecentInflation } from "./projection-service";

/** Official inflation of the last year with its source, written out. `undefined` without recent figures. */
export async function describeRecentInflation(
  currency: CurrencyCode,
  asOf: IsoDate,
): Promise<string | undefined> {
  const inflation = await findRecentInflation(currency, asOf);
  if (inflation === undefined) return undefined;
  const t = await getTranslations("projection");
  const locale = FORMAT_LOCALE_BY_LOCALE[await getLocale()];
  return t("inflationFact", {
    month: formatYearMonth(inflation.lastMonth, { locale }),
    rate: formatPercent(inflation.rate, { locale, maximumFractionDigits: 1 }),
    publisher: inflation.publisher,
  });
}
