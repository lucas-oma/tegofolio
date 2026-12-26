// SPDX-License-Identifier: AGPL-3.0-only
import { Decimal, err, isPhysicalAsset, ok, parseCurrencyCode, parseIsoDate, type Result } from "@tego/core";
import { listInstrumentAliases } from "@tego/jurisdictions-loader/catalog";

import { type AppError } from "../../server/domain-error-mapping";
import { type TenantContext } from "../../server/tenant-context";
import { type AccountRepository } from "../accounts/account-repository";
import { type InstitutionRepository } from "../institutions/institution-repository";
import { resolveIssuer } from "../products/product-issuer";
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
  repositories: {
    readonly accounts: AccountRepository;
    readonly balances: BalanceRepository;
    readonly institutions: InstitutionRepository;
  },
): Promise<Result<{ readonly positionId: string }, AppError>> {
  // Claims only come from settling a failure (ADR-0028 §4).
  if (input.instrumentType === "claim") return err({ code: "invalid_request" });
  // A house or a car isn't kept in an account (ADR-0037 §1).
  if (isPhysicalAsset(input.instrumentType)) return err({ code: "invalid_request" });
  if (input.overdueAmount !== undefined && input.instrumentType !== "liability") {
    return err({ code: "invalid_request" });
  }
  if (!isValidOverdueAmount(input)) return err({ code: "overdue_exceeds_debt" });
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

  const issuer = await resolveIssuer(
    context,
    {
      issuerInstitutionId: input.issuerInstitutionId,
      instrumentType: input.instrumentType,
      accountInstitutionId: account.institution?.id,
    },
    repositories.institutions,
  );
  if (!issuer.ok) return issuer;

  const positionId = await repositories.balances.addBalance(context.tenantId, {
    accountId: account.id,
    instrumentType: input.instrumentType,
    alias,
    name: input.name,
    issuerInstitutionId: issuer.value,
    currency: currency.value,
    asOfDate: asOfDate.value,
    principalAmount: input.principalAmount,
    accruedInterestAmount: input.accruedInterestAmount ?? null,
    overdueAmount: input.overdueAmount ?? null,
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
  if (!isValidOverdueAmount(input)) return err({ code: "overdue_exceeds_debt" });
  const recorded = await balances.recordSnapshot(context.tenantId, input.positionId, {
    asOfDate: asOfDate.value,
    principalAmount: input.principalAmount,
    accruedInterestAmount: input.accruedInterestAmount ?? null,
    overdueAmount: input.overdueAmount ?? null,
  });
  return recorded ? ok(undefined) : err({ code: "not_found" });
}

/** The overdue part of a debt can't be more than the whole debt. */
function isValidOverdueAmount(input: {
  readonly principalAmount: string;
  readonly overdueAmount?: string | undefined;
}): boolean {
  return (
    input.overdueAmount === undefined ||
    new Decimal(input.overdueAmount).lessThanOrEqualTo(new Decimal(input.principalAmount))
  );
}
