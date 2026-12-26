// SPDX-License-Identifier: AGPL-3.0-only
import {
  canKeepRecordedPayments,
  err,
  FIXED_RATE_INSTRUMENT_TYPES,
  generateCashflowSchedule,
  NO_HOLIDAYS_CALENDAR,
  parseCurrencyCode,
  planExpectedCashflows,
  type IsoDate,
  type Result,
  ok,
} from "@tego/core";
import { parseFixedRateTerms } from "@tego/db";

import { type AppError } from "../../server/domain-error-mapping";
import { type TenantContext } from "../../server/tenant-context";
import { type ProductRepository } from "../products/product-repository";
import { type ResolutionRepository } from "../resolutions/resolution-repository";
import { type CashflowRepository } from "./cashflow-repository";
import { syncPositionCashflows, type CalendarLoader } from "./cashflow-service";
import { type DepositRepository } from "./deposit-repository";
import { type CorrectDepositTermsInput } from "./deposit-schemas";
import { prepareDepositTerms } from "./deposit-service";

/**
 * Corrects the terms of a deposit or bond entered with a mistake, then works out its pending payments again
 * (ADR-0031). Recorded payments never change, so it's refused when one wouldn't fit the new terms. Currency,
 * product and holiday calendar stay as they were.
 */
export async function correctDepositTerms(
  context: TenantContext,
  input: CorrectDepositTermsInput,
  dependencies: {
    readonly products: ProductRepository;
    readonly deposits: DepositRepository;
    readonly cashflows: CashflowRepository;
    readonly resolutions: ResolutionRepository;
    readonly loadCalendar: CalendarLoader;
    readonly asOf: IsoDate;
  },
): Promise<Result<void, AppError>> {
  const { products, deposits, cashflows, resolutions, loadCalendar, asOf } = dependencies;
  const { tenantId } = context;
  const deposit = await deposits.findDeposit(tenantId, input.positionId);
  if (deposit === undefined) return err({ code: "position_not_found" });
  const currency = parseCurrencyCode(deposit.instrument.currency);
  const instrumentType = FIXED_RATE_INSTRUMENT_TYPES.find(
    (type) => type === deposit.instrument.instrumentType,
  );
  if (!currency.ok || instrumentType === undefined) return err({ code: "invalid_stored_terms" });
  const current = parseFixedRateTerms(deposit.instrument.terms, currency.value);
  if (!current.ok) return err({ code: "invalid_stored_terms", details: current.error.details });

  const history = await products.findHistory(tenantId, input.positionId);
  if (history === undefined) return err({ code: "position_not_found" });
  const stopped = await resolutions.listStoppedPositions(tenantId, asOf);
  if (history.isPartOfSettlement || stopped.has(input.positionId)) {
    return err({ code: "product_at_failed_institution" });
  }
  if (history.isMoved) return err({ code: "product_moved" });
  if (history.isRenewed) return err({ code: "product_renewed" });
  // A renewal starts the day the previous deposit was paid.
  if (history.isRenewal && input.startDate !== current.value.terms.startDate) {
    return err({ code: "renewal_start_fixed" });
  }

  const prepared = prepareDepositTerms({ ...input, instrumentType, currency: currency.value }, undefined);
  if (!prepared.ok) return prepared;
  const { startDate, maturityDate } = prepared.value;
  const { calendar } = current.value;
  const terms = { ...prepared.value.stored, calendar };
  const parsed = parseFixedRateTerms(terms, currency.value);
  if (!parsed.ok) return err({ code: "invalid_request" });
  const loaded = calendar === null ? null : await loadCalendar(calendar);
  if (loaded === undefined) return err({ code: "calendar_not_found" });
  const schedule = generateCashflowSchedule({
    terms: parsed.value.terms,
    calendar: loaded?.calendar ?? NO_HOLIDAYS_CALENDAR,
  });
  if (!schedule.ok) return err({ code: "invalid_terms", details: schedule.error.details });
  const existing = await cashflows.listExpectedCashflows(tenantId, input.positionId);
  if (!canKeepRecordedPayments({ existing, planned: planExpectedCashflows(schedule.value) })) {
    return err({ code: "recorded_payments_conflict" });
  }

  await products.correctTerms(tenantId, input.positionId, {
    terms,
    startDate,
    maturityDate,
    correctedBy: context.userId,
  });
  const synced = await syncPositionCashflows(
    { tenantId, positionId: input.positionId, asOf },
    { cashflows, loadCalendar },
  );
  return synced.ok ? ok(undefined) : synced;
}
