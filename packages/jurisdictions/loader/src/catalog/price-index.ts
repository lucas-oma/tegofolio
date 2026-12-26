// SPDX-License-Identifier: AGPL-3.0-only
/** `@tego/jurisdictions-loader/price-index`: official consumer prices, to compare with inflation (ADR-0037 §5). */
import { type CurrencyCode, type Decimal, type IsoDate } from "@tego/core";
import { priceIndexSchema, type PriceIndex } from "@tego/jurisdictions-schema";

import { PRICE_INDEX_LOADERS } from "./price-index-catalog.generated";

/** The price index of a currency; `undefined` when no pack has one. */
export async function loadPriceIndex(currency: CurrencyCode): Promise<PriceIndex | undefined> {
  const load = Object.hasOwn(PRICE_INDEX_LOADERS, currency) ? PRICE_INDEX_LOADERS[currency] : undefined;
  return load === undefined ? undefined : priceIndexSchema.parse((await load()).default);
}

/** Offices publish weeks after the month ends, and sometimes skip one. An older figure would hide inflation. */
const MAX_MONTHS_OLD = 3;

const toMonthNumber = (value: string): number => Number(value.slice(0, 4)) * 12 + Number(value.slice(5, 7));

/** Prices in the month of `date`, or in the last month published before it if it isn't too old. */
export function findPriceIndexOn({ months }: Pick<PriceIndex, "months">, date: IsoDate): Decimal | undefined {
  const latest = months.findLast(({ month }) => month <= date.slice(0, 7));
  return latest === undefined || toMonthNumber(date) - toMonthNumber(latest.month) > MAX_MONTHS_OLD
    ? undefined
    : latest.value;
}
