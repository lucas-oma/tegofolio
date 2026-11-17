// SPDX-License-Identifier: AGPL-3.0-only
"use server";

import { revalidatePath } from "next/cache";

import { parseLocalizedDecimal } from "../../i18n/parse-localized-decimal";
import { type ActionResult } from "../../server/action-result";
import { getDatabase } from "../../server/database";
import { getLocaleFromForm } from "../../server/locale-from-form";
import { getRequestTenantContext } from "../../server/request-tenant-context";
import { createAccountRepository } from "../accounts/account-repository";
import { createBalanceRepository } from "./balance-repository";
import { addBalanceInputSchema } from "./balance-schemas";
import { addBalance } from "./balance-service";

function field(formData: FormData, name: string): string | undefined {
  const value = formData.get(name);
  return typeof value === "string" && value.trim() !== "" ? value.trim() : undefined;
}

/** Adds a product with its balance to an account. Amounts are typed in the user's locale. */
export async function addBalanceAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const context = await getRequestTenantContext();
  if (!context.ok) return { ok: false, code: context.error.code };
  const { formatLocale } = getLocaleFromForm(formData);

  const amountFields = ["principalAmount", "accruedInterestAmount", "annualRatePercent"] as const;
  const amounts: Partial<Record<(typeof amountFields)[number], string>> = {};
  for (const name of amountFields) {
    const raw = field(formData, name);
    if (raw === undefined) continue;
    const parsed = parseLocalizedDecimal(raw, formatLocale);
    if (parsed === undefined) return { ok: false, code: "invalid_amount" };
    amounts[name] = parsed;
  }

  // The product picker sends "<core type>" or "<core type>:<local alias>".
  const [instrumentType, aliasKey] = (field(formData, "product") ?? "").split(":");
  const input = addBalanceInputSchema.safeParse({
    accountId: field(formData, "accountId"),
    instrumentType,
    aliasKey,
    name: field(formData, "name"),
    currency: field(formData, "currency"),
    asOfDate: field(formData, "asOfDate"),
    maturityDate: field(formData, "maturityDate"),
    ...amounts,
  });
  if (!input.success) return { ok: false, code: "invalid_request" };
  const db = getDatabase();
  const added = await addBalance(context.value, input.data, {
    accounts: createAccountRepository(db),
    balances: createBalanceRepository(db),
  });
  if (!added.ok) return { ok: false, code: added.error.code };
  revalidatePath("/", "layout");
  return { ok: true };
}
