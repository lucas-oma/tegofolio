// SPDX-License-Identifier: AGPL-3.0-only
import { Decimal, err, ok, parseCurrencyCode, parseIsoDate, type Result } from "@tego/core";
import { listInstrumentAliases } from "@tego/jurisdictions-loader/catalog";

import { type AppError } from "../../server/domain-error-mapping";
import { type TenantContext } from "../../server/tenant-context";
import { type AccountRepository } from "../accounts/account-repository";
import { type BalanceRepository } from "./balance-repository";
import { type AddBalanceInput, type RecordBalanceInput } from "./balance-schemas";

/**
 * Adds a product and its balance to an account (balances-only tracking). A local product name must exist
 * in the pack of the account's institution and match the chosen core type, so screens never hard-code
 * country-specific products.
 */
export async function addBalance(
  context: TenantContext,
  input: AddBalanceInput,
  repositories: { readonly accounts: AccountRepository; readonly balances: BalanceRepository },
): Promise<Result<{ readonly positionId: string }, AppError>> {
  const account = await repositories.accounts.findAccount(context.tenantId, input.accountId);
  if (account === undefined) return err({ code: "account_not_found" });

  let alias: { key: string; jurisdictionCode: string } | null = null;
  if (input.aliasKey !== undefined) {
    const jurisdictionCode = account.institution?.jurisdictionCode;
    const known =
      jurisdictionCode === undefined
        ? undefined
        : listInstrumentAliases(jurisdictionCode).find((candidate) => candidate.id === input.aliasKey);
    if (jurisdictionCode === undefined || known?.instrumentType !== input.instrumentType) {
      return err({ code: "product_not_available" });
    }
    alias = { key: input.aliasKey, jurisdictionCode };
  }

  const currency = parseCurrencyCode(input.currency);
  const asOfDate = parseIsoDate(input.asOfDate);
  const maturityDate = input.maturityDate === undefined ? undefined : parseIsoDate(input.maturityDate);
  if (!currency.ok || !asOfDate.ok || (maturityDate !== undefined && !maturityDate.ok)) {
    return err({ code: "invalid_request" });
  }

  const positionId = await repositories.balances.addBalance(context.tenantId, {
    accountId: account.id,
    instrumentType: input.instrumentType,
    alias,
    name: input.name,
    currency: currency.value,
    asOfDate: asOfDate.value,
    principalAmount: input.principalAmount,
    accruedInterestAmount: input.accruedInterestAmount ?? null,
    maturityDate: maturityDate?.ok === true ? maturityDate.value : null,
    // Rates are fractions internally (CONTRIBUTING §2): "9.5" % becomes "0.095".
    annualRate:
      input.annualRatePercent === undefined
        ? null
        : new Decimal(input.annualRatePercent).dividedBy(100).toString(),
  });
  return ok({ positionId });
}

/** Records the balance of an existing position on a date. */
export async function recordBalance(
  context: TenantContext,
  input: RecordBalanceInput,
  balances: BalanceRepository,
): Promise<Result<void, AppError>> {
  const asOfDate = parseIsoDate(input.asOfDate);
  if (!asOfDate.ok) return err({ code: "invalid_request" });
  const recorded = await balances.recordSnapshot(context.tenantId, input.positionId, {
    asOfDate: asOfDate.value,
    principalAmount: input.principalAmount,
    accruedInterestAmount: input.accruedInterestAmount ?? null,
  });
  return recorded ? ok(undefined) : err({ code: "not_found" });
}
