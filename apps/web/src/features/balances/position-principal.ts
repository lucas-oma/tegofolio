// SPDX-License-Identifier: AGPL-3.0-only
import { createMoney, negateMoney, parseCurrencyCode, type Money } from "@tego/core";
import { parseFixedRateTerms } from "@tego/db";

import { type PositionWithBalance } from "./balance-repository";

/**
 * A position's principal: from its terms when valued by accrual, else from its latest balance. Negative for a
 * debt.
 */
export function getPositionPrincipal(position: PositionWithBalance): Money | undefined {
  const currency = parseCurrencyCode(position.instrument.currency);
  if (!currency.ok) return undefined;
  if (position.instrument.valuationMode === "accrual") {
    const parsed = parseFixedRateTerms(position.instrument.terms, currency.value);
    return parsed.ok ? parsed.value.terms.principal : undefined;
  }
  if (position.latest === null) return undefined;
  const principal = createMoney(position.latest.principalAmount, currency.value);
  return position.instrument.instrumentType === "liability" ? negateMoney(principal) : principal;
}
