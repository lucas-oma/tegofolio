// SPDX-License-Identifier: AGPL-3.0-only
import { createMoney, parseCurrencyCode, type Money } from "@tego/core";
import { parseFixedRateTerms } from "@tego/db";

import { type PositionWithBalance } from "./balance-repository";

/** A position's principal: from its terms when valued by accrual, else from its latest balance. */
export function getPositionPrincipal(position: PositionWithBalance): Money | undefined {
  const currency = parseCurrencyCode(position.instrument.currency);
  if (!currency.ok) return undefined;
  if (position.instrument.valuationMode === "accrual") {
    const parsed = parseFixedRateTerms(position.instrument.terms, currency.value);
    return parsed.ok ? parsed.value.terms.principal : undefined;
  }
  return position.latest === null ? undefined : createMoney(position.latest.principalAmount, currency.value);
}
