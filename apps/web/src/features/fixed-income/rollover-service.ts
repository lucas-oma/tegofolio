// SPDX-License-Identifier: AGPL-3.0-only
import {
  addMoney,
  createMoney,
  createRate,
  Decimal,
  err,
  generateRolloverTerms,
  NO_HOLIDAYS_CALENDAR,
  ok,
  parseCurrencyCode,
  parseIsoDate,
  type IsoDate,
  type Result,
} from "@tego/core";
import { parseFixedRateTerms, serializeFixedRateTerms } from "@tego/db";

import { type AppError } from "../../server/domain-error-mapping";
import { type TenantContext } from "../../server/tenant-context";
import { type ProductHistory } from "../products/product-repository";
import { type ResolutionRepository } from "../resolutions/resolution-repository";
import { type CashflowRepository } from "./cashflow-repository";
import { syncPositionCashflows, type CalendarLoader } from "./cashflow-service";
import { type DepositRepository } from "./deposit-repository";
import { type RolloverRepository } from "./rollover-repository";
import { type RolloverInput, type UndoRenewalInput } from "./rollover-schemas";

type RolloverDependencies = {
  readonly deposits: DepositRepository;
  readonly rollovers: RolloverRepository;
  readonly cashflows: CashflowRepository;
  readonly loadCalendar: CalendarLoader;
  readonly asOf: IsoDate;
};

/**
 * Renews a matured deposit (a rollover, ADR-0019): the new deposit starts on the matured one's payment date
 * with the same conditions unless changed, the new rate and maturity from the receipt, and as capital the
 * principal plus, if reinvested, the final interest (or the amount printed on the new certificate). The
 * reinvested money is recorded as received on the matured deposit, which is closed, so returns continue
 * across the chain.
 */
export async function renewDeposit(
  context: TenantContext,
  input: RolloverInput,
  dependencies: RolloverDependencies,
): Promise<Result<{ readonly positionId: string }, AppError>> {
  const deposit = await dependencies.deposits.findDeposit(context.tenantId, input.positionId);
  if (deposit === undefined) return err({ code: "position_not_found" });
  const currency = parseCurrencyCode(deposit.instrument.currency);
  if (!currency.ok) return err({ code: "invalid_stored_terms" });
  const parsed = parseFixedRateTerms(deposit.instrument.terms, currency.value);
  if (!parsed.ok) return err({ code: "invalid_stored_terms", details: parsed.error.details });
  const matured = parsed.value.terms;
  if (dependencies.asOf < matured.maturityDate) return err({ code: "not_matured" });
  if ((await dependencies.rollovers.findRenewal(context.tenantId, deposit.positionId)) !== undefined) {
    return err({ code: "already_renewed" });
  }

  const maturityDate = parseIsoDate(input.maturityDate);
  if (!maturityDate.ok) return err({ code: "invalid_request" });
  const loaded =
    parsed.value.calendar === null ? null : await dependencies.loadCalendar(parsed.value.calendar);
  const calendar = loaded?.calendar ?? NO_HOLIDAYS_CALENDAR;
  const renewed = generateRolloverTerms({
    maturedTerms: matured,
    calendar,
    reinvestInterest: input.reinvestInterest,
    rate: createRate(new Decimal(input.annualRatePercent).dividedBy(100)),
    maturityDate: maturityDate.value,
    overrides: input.couponFrequency === undefined ? {} : { couponFrequency: input.couponFrequency },
  });
  if (!renewed.ok) return err({ code: "invalid_terms", details: renewed.error.details });
  const principal =
    input.principalAmount === undefined
      ? renewed.value.principal
      : createMoney(input.principalAmount, currency.value);
  if (principal.amount.lessThanOrEqualTo(0)) return err({ code: "invalid_request" });
  const terms = { ...renewed.value, principal };

  // The reinvested money settles the matured deposit's final payments (unless already recorded as paid).
  const payments = await dependencies.cashflows.listExpectedCashflows(context.tenantId, deposit.positionId);
  const open = payments.filter(
    ({ unadjustedDate, status }) =>
      unadjustedDate === matured.maturityDate && status !== "paid" && status !== "cancelled",
  );
  const principalRow = open.find(({ kind }) => kind === "principal");
  const couponRow = open.find(({ kind }) => kind === "coupon");
  const principalMoved = Decimal.min(principal.amount, matured.principal.amount);
  const interestMoved = principal.amount.minus(matured.principal.amount);
  const receipts = [
    ...(principalRow === undefined
      ? []
      : [{ cashflowId: principalRow.id, type: "redemption" as const, amount: principalMoved.toFixed() }]),
    ...(input.reinvestInterest && couponRow !== undefined && interestMoved.isPositive()
      ? [{ cashflowId: couponRow.id, type: "interest" as const, amount: interestMoved.toFixed() }]
      : []),
  ];

  const positionId = await dependencies.rollovers.createRollover(context.tenantId, {
    maturedPositionId: deposit.positionId,
    terms: serializeFixedRateTerms(terms, parsed.value.calendar),
    startDate: terms.startDate,
    maturityDate: terms.maturityDate,
    receipts,
    createdBy: context.userId,
  });
  if (positionId === undefined) return err({ code: "already_renewed" });

  for (const id of [deposit.positionId, positionId]) {
    const synced = await syncPositionCashflows(
      { tenantId: context.tenantId, positionId: id, asOf: dependencies.asOf },
      { cashflows: dependencies.cashflows, loadCalendar: dependencies.loadCalendar },
    );
    if (!synced.ok) return synced;
  }
  return ok({ positionId });
}

/** What has to be undone before undoing a renewal, if anything. */
function findUndoBlocker(history: ProductHistory): AppError | undefined {
  if (history.isPartOfSettlement) return { code: "product_at_failed_institution" };
  if (history.isMoved) return { code: "product_moved" };
  if (history.isRenewed) return { code: "product_renewed" };
  if (history.hasEntries) return { code: "product_has_payments" };
  return undefined;
}

/**
 * Undoes a renewal (ADR-0033): the renewed deposit stops counting and the previous one is as it was just before.
 * Refused, saying what to undo first, once the renewed deposit has a history of its own.
 */
export async function undoRenewal(
  context: TenantContext,
  input: UndoRenewalInput,
  dependencies: Omit<RolloverDependencies, "deposits"> & { readonly resolutions: ResolutionRepository },
): Promise<Result<{ readonly previousPositionId: string }, AppError>> {
  const { tenantId, userId } = context;
  const { rollovers, resolutions, cashflows, loadCalendar, asOf } = dependencies;
  const stopped = await resolutions.listStoppedPositions(tenantId, asOf);
  if (stopped.has(input.positionId)) return err({ code: "product_at_failed_institution" });
  const outcome = await rollovers.undoRollover(tenantId, input.positionId, {
    reversedOn: asOf,
    undoneBy: userId,
    canUndo: (history) => findUndoBlocker(history) === undefined,
  });
  if (outcome === undefined) return err({ code: "position_not_found" });
  if (!("previousPositionId" in outcome)) {
    return err(findUndoBlocker(outcome) ?? { code: "position_not_found" });
  }
  const { previousPositionId } = outcome;
  const synced = await syncPositionCashflows(
    { tenantId, positionId: previousPositionId, asOf },
    { cashflows, loadCalendar },
  );
  return synced.ok ? ok({ previousPositionId }) : synced;
}

/** The capital a renewal would start with by default (for the form's prefill). */
export function calculateDefaultRenewalPrincipal(options: {
  readonly principal: Parameters<typeof addMoney>[0];
  readonly finalInterest: Parameters<typeof addMoney>[0] | undefined;
  readonly reinvestInterest: boolean;
}) {
  return options.reinvestInterest && options.finalInterest !== undefined
    ? addMoney(options.principal, options.finalInterest)
    : options.principal;
}
