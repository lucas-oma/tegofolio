// SPDX-License-Identifier: AGPL-3.0-only
import { isInstrumentType, isIssuerObligation } from "@tego/core";

/**
 * Whether a product can be owed by someone other than the institution that keeps it (deposits and bonds).
 * In its own file because forms use it in the browser.
 */
export function canHaveIssuer(instrumentType: string): boolean {
  return isInstrumentType(instrumentType) && isIssuerObligation(instrumentType) && instrumentType !== "cash";
}
