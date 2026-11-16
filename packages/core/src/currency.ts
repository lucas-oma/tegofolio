// SPDX-License-Identifier: AGPL-3.0-only
import { type Brand } from "./brand";
import { MINOR_UNITS_BY_CURRENCY_CODE } from "./currency-table";
import { type DomainError } from "./domain-error";
import { InvariantViolationError } from "./invariant-violation-error";
import { err, ok, type Result } from "./result";

/** An active ISO 4217 alphabetic currency code, uppercase (e.g. `"PYG"`, `"USD"`). */
export type CurrencyCode = Brand<string, "currency_code">;

const minorUnitsByCode: ReadonlyMap<string, number> = new Map(Object.entries(MINOR_UNITS_BY_CURRENCY_CODE));

/** Returned when a string isn't an active ISO 4217 currency code. */
export type InvalidCurrencyCodeError = DomainError<"invalid_currency_code">;

/** Type guard: whether `value` is an active ISO 4217 currency code. */
export function isCurrencyCode(value: string): value is CurrencyCode {
  return minorUnitsByCode.has(value);
}

/** Validates an ISO 4217 code. Case-sensitive: codes are always uppercase. */
export function parseCurrencyCode(value: string): Result<CurrencyCode, InvalidCurrencyCodeError> {
  return isCurrencyCode(value) ? ok(value) : err({ code: "invalid_currency_code", details: { value } });
}

/**
 * Number of minor-unit digits of a currency per ISO 4217 (PYG → 0, USD → 2, BHD → 3). Used for
 * rounding at boundaries and for display.
 */
export function getMinorUnits(currency: CurrencyCode): number {
  const minorUnits = minorUnitsByCode.get(currency);
  if (minorUnits === undefined) {
    // Unreachable: a CurrencyCode can only be created from a code in the table.
    throw new InvariantViolationError("unknown_currency_code", `No minor units for ${currency}`);
  }
  return minorUnits;
}
