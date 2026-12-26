// SPDX-License-Identifier: AGPL-3.0-only
import {
  Decimal,
  err,
  generateCashflowSchedule,
  NO_HOLIDAYS_CALENDAR,
  ok,
  parseIsoDate,
  type IsoDate,
  type Result,
} from "@tego/core";
import { parseFixedRateTerms, type CalendarReference } from "@tego/db";
import { listInstrumentAliases } from "@tego/jurisdictions-loader/catalog";

import { type AppError } from "../../server/domain-error-mapping";
import { type TenantContext } from "../../server/tenant-context";
import { type AccountRepository } from "../accounts/account-repository";
import { type InstitutionRepository } from "../institutions/institution-repository";
import { resolveIssuer } from "../products/product-issuer";
import { type CashflowRepository } from "./cashflow-repository";
import { syncPositionCashflows, type CalendarLoader } from "./cashflow-service";
import { type DepositRepository } from "./deposit-repository";
import { type AddDepositInput } from "./deposit-schemas";

const toFraction = (percent: string): string => new Decimal(percent).dividedBy(100).toFixed();

/**
 * The calendar for a deposit: the local product's, or, for a generic product, the one the institution's
 * pack uses for the same instrument type. `null` (every day counts) without an institution or pack.
 */
function findCalendarReference(
  jurisdictionCode: string | undefined,
  aliasKey: string | undefined,
  instrumentType: string,
): CalendarReference | null {
  if (jurisdictionCode === undefined) return null;
  const aliases = listInstrumentAliases(jurisdictionCode);
  const product =
    aliases.find(({ id }) => id === aliasKey) ??
    aliases.find((alias) => alias.instrumentType === instrumentType && alias.termDefaults !== null);
  const calendarKey = product?.termDefaults?.calendar;
  return calendarKey === undefined ? null : { jurisdictionCode, calendarKey };
}

/**
 * Checks a deposit's input against the account's jurisdiction and builds its stored terms (ADR-0019),
 * without saving anything: the local product must exist in that pack with the same type, and the terms must
 * produce a schedule. Shared by the form and the CSV import preview, so both reject the same rows.
 */
export function prepareDepositTerms(
  input: Omit<AddDepositInput, "accountId" | "name">,
  jurisdictionCode: string | undefined,
): Result<
  { readonly stored: Record<string, unknown>; readonly startDate: IsoDate; readonly maturityDate: IsoDate },
  AppError
> {
  if (input.aliasKey !== undefined) {
    const known =
      jurisdictionCode === undefined
        ? undefined
        : listInstrumentAliases(jurisdictionCode).find(({ id }) => id === input.aliasKey);
    if (known?.instrumentType !== input.instrumentType) return err({ code: "product_not_available" });
  }
  const rule = input.earlyRedemption;
  const stored = {
    schemaVersion: 1,
    principal: new Decimal(input.principalAmount).toFixed(),
    rate: toFraction(input.annualRatePercent),
    startDate: input.startDate,
    maturityDate: input.maturityDate,
    couponFrequency: input.couponFrequency,
    dayCount: input.dayCount,
    compounding: input.compounding,
    businessDayConvention: input.businessDayConvention,
    calendar: findCalendarReference(jurisdictionCode, input.aliasKey, input.instrumentType),
    earlyRedemption:
      rule.type === "reduced_rate"
        ? { type: rule.type, rate: toFraction(rule.ratePercent) }
        : rule.type === "forfeit_accrued_fraction"
          ? { type: rule.type, fraction: toFraction(rule.fractionPercent) }
          : rule,
  };
  const parsed = parseFixedRateTerms(stored, input.currency);
  if (!parsed.ok) return err({ code: "invalid_request" });
  const schedule = generateCashflowSchedule({ terms: parsed.value.terms, calendar: NO_HOLIDAYS_CALENDAR });
  if (!schedule.ok) return err({ code: "invalid_terms", details: schedule.error.details });
  const startDate = parseIsoDate(input.startDate);
  const maturityDate = parseIsoDate(input.maturityDate);
  if (!startDate.ok || !maturityDate.ok) return err({ code: "invalid_request" });
  return ok({ stored, startDate: startDate.value, maturityDate: maturityDate.value });
}

/**
 * Adds a fixed-rate deposit or bond with its full terms, then creates its expected payments as of `asOf`.
 * A local product must exist in the pack of the account's institution and match the chosen type.
 */
export async function addDeposit(
  context: TenantContext,
  input: AddDepositInput,
  dependencies: {
    readonly accounts: AccountRepository;
    readonly deposits: DepositRepository;
    readonly institutions: InstitutionRepository;
    readonly cashflows: CashflowRepository;
    readonly loadCalendar: CalendarLoader;
    readonly asOf: IsoDate;
  },
): Promise<Result<{ readonly positionId: string }, AppError>> {
  const account = await dependencies.accounts.findAccount(context.tenantId, input.accountId);
  if (account === undefined) return err({ code: "account_not_found" });
  const jurisdictionCode = account.institution?.jurisdictionCode;

  const prepared = prepareDepositTerms(input, jurisdictionCode);
  if (!prepared.ok) return prepared;
  const { stored, startDate, maturityDate } = prepared.value;
  const issuer = await resolveIssuer(
    context,
    {
      issuerInstitutionId: input.issuerInstitutionId,
      instrumentType: input.instrumentType,
      accountInstitutionId: account.institution?.id,
    },
    dependencies.institutions,
  );
  if (!issuer.ok) return issuer;

  const positionId = await dependencies.deposits.addDeposit(context.tenantId, {
    accountId: account.id,
    instrumentType: input.instrumentType,
    alias:
      input.aliasKey === undefined || jurisdictionCode === undefined
        ? null
        : { key: input.aliasKey, jurisdictionCode },
    name: input.name,
    issuerInstitutionId: issuer.value,
    currency: input.currency,
    terms: stored,
    startDate,
    maturityDate,
  });
  if (positionId === undefined) return err({ code: "account_not_found" });

  const synced = await syncPositionCashflows(
    { tenantId: context.tenantId, positionId, asOf: dependencies.asOf },
    { cashflows: dependencies.cashflows, loadCalendar: dependencies.loadCalendar },
  );
  if (!synced.ok) return synced;
  return ok({ positionId });
}
