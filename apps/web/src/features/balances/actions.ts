// SPDX-License-Identifier: AGPL-3.0-only
"use server";

import { revalidatePath } from "next/cache";

import { parseLocalizedDecimal } from "../../i18n/parse-localized-decimal";
import { type ActionResult } from "../../server/action-result";
import { getDatabase } from "../../server/database";
import { getLocaleFromForm } from "../../server/locale-from-form";
import { getRequestTenantContext } from "../../server/request-tenant-context";
import { createAccountRepository } from "../accounts/account-repository";
import { readInstitutionFromForm } from "../institutions/institution-from-form";
import { createInstitutionRepository } from "../institutions/institution-repository";
import { createBalanceRepository } from "./balance-repository";
import { addBalanceInputSchema, recordBalanceInputSchema } from "./balance-schemas";
import { addBalance, recordBalance } from "./balance-service";

function field(formData: FormData, name: string): string | undefined {
  const value = formData.get(name);
  return typeof value === "string" && value.trim() !== "" ? value.trim() : undefined;
}

const AMOUNT_FIELDS = [
  "principalAmount",
  "accruedInterestAmount",
  "overdueAmount",
  "annualRatePercent",
] as const;

/** The form's amounts as decimal strings; `undefined` if one isn't a number in the user's locale. */
function readAmounts(
  formData: FormData,
  formatLocale: Parameters<typeof parseLocalizedDecimal>[1],
): Partial<Record<(typeof AMOUNT_FIELDS)[number], string>> | undefined {
  const amounts: Partial<Record<(typeof AMOUNT_FIELDS)[number], string>> = {};
  for (const name of AMOUNT_FIELDS) {
    const raw = field(formData, name);
    if (raw === undefined) continue;
    const parsed = parseLocalizedDecimal(raw, formatLocale);
    if (parsed === undefined) return undefined;
    amounts[name] = parsed;
  }
  return amounts;
}

/** Adds a product with its balance to an account. Amounts are typed in the user's locale. */
export async function addBalanceAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const context = await getRequestTenantContext();
  if (!context.ok) return { ok: false, code: context.error.code };
  const { formatLocale } = getLocaleFromForm(formData);

  const amounts = readAmounts(formData, formatLocale);
  if (amounts === undefined) return { ok: false, code: "invalid_amount" };

  const db = getDatabase();
  const institutions = createInstitutionRepository(db);
  const issuer = await readInstitutionFromForm(context.value, formData, "issuerInstitutionId", institutions);
  if (!issuer.ok) return { ok: false, code: issuer.error.code };

  // The product picker sends "<core type>" or "<core type>:<local alias>".
  const [instrumentType, aliasKey] = (field(formData, "product") ?? "").split(":");
  const input = addBalanceInputSchema.safeParse({
    accountId: field(formData, "accountId"),
    instrumentType,
    aliasKey,
    name: field(formData, "name"),
    issuerInstitutionId: issuer.value,
    currency: field(formData, "currency"),
    asOfDate: field(formData, "asOfDate"),
    maturityDate: field(formData, "maturityDate"),
    ...amounts,
  });
  if (!input.success) return { ok: false, code: "invalid_request" };
  const added = await addBalance(context.value, input.data, {
    accounts: createAccountRepository(db),
    institutions,
    balances: createBalanceRepository(db),
  });
  if (!added.ok) return { ok: false, code: added.error.code };
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Records a new balance for a product tracked by balance. */
export async function recordBalanceAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const context = await getRequestTenantContext();
  if (!context.ok) return { ok: false, code: context.error.code };
  const { formatLocale } = getLocaleFromForm(formData);
  const amounts = readAmounts(formData, formatLocale);
  if (amounts === undefined) return { ok: false, code: "invalid_amount" };
  const input = recordBalanceInputSchema.safeParse({
    positionId: field(formData, "positionId"),
    asOfDate: field(formData, "asOfDate"),
    ...amounts,
  });
  if (!input.success) return { ok: false, code: "invalid_request" };
  const recorded = await recordBalance(context.value, input.data, createBalanceRepository(getDatabase()));
  if (!recorded.ok) return { ok: false, code: recorded.error.code };
  revalidatePath("/", "layout");
  return { ok: true };
}
