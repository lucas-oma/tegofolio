// SPDX-License-Identifier: AGPL-3.0-only
import { err, ok, type InstrumentType, type Result } from "@tego/core";
import { listInstrumentAliases } from "@tego/jurisdictions-loader/catalog";

import { type AppError } from "../../server/domain-error-mapping";
import { type AccountSummary } from "../accounts/account-repository";

/**
 * The local product name chosen for an account. It must exist in the pack of the account's institution and
 * match the core type, so screens never hard-code country-specific products. `null` for generic products.
 */
export function resolveProductAlias(
  input: { readonly instrumentType: InstrumentType; readonly aliasKey?: string | undefined },
  account: AccountSummary,
): Result<{ readonly key: string; readonly jurisdictionCode: string } | null, AppError> {
  if (input.aliasKey === undefined) return ok(null);
  const jurisdictionCode = account.institution?.jurisdictionCode;
  if (jurisdictionCode === undefined) return err({ code: "product_not_available" });
  const known = listInstrumentAliases(jurisdictionCode).find(({ id }) => id === input.aliasKey);
  return known?.instrumentType === input.instrumentType
    ? ok({ key: input.aliasKey, jurisdictionCode })
    : err({ code: "product_not_available" });
}
