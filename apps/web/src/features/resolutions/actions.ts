// SPDX-License-Identifier: AGPL-3.0-only
"use server";

import { findBusinessDayCalendar } from "@tego/db";
import { revalidatePath } from "next/cache";
import { getTranslations } from "next-intl/server";

import { getServerEnv } from "../../env";
import { parseLocalizedDecimal } from "../../i18n/parse-localized-decimal";
import { type ActionResult } from "../../server/action-result";
import { getBusinessDate } from "../../server/business-date";
import { getDatabase } from "../../server/database";
import { getLocaleFromForm } from "../../server/locale-from-form";
import { getRequestTenantContext } from "../../server/request-tenant-context";
import { createBalanceRepository } from "../balances/balance-repository";
import { createCashflowRepository } from "../fixed-income/cashflow-repository";
import { createDepositRepository } from "../fixed-income/deposit-repository";
import { createInstitutionRepository } from "../institutions/institution-repository";
import { createCoverageDependencies } from "../insurance-coverage/create-coverage-dependencies";
import {
  recordClaimPayment,
  setExpectedRecovery,
  transferClaim,
  undoClaimPayment,
} from "./claim-payment-service";
import { createPayoutStageRepository } from "./payout-stage-repository";
import { addPayoutStage, removePayoutStage } from "./payout-stage-service";
import { createResolutionRepository } from "./resolution-repository";
import {
  addPayoutStageInputSchema,
  markInstitutionStatusInputSchema,
  recordClaimPaymentInputSchema,
  removePayoutStageInputSchema,
  retractInstitutionStatusInputSchema,
  setExpectedRecoveryInputSchema,
  settleInstitutionInputSchema,
  transferClaimInputSchema,
  transferPositionsInputSchema,
  undoClaimPaymentInputSchema,
  undoSettlementInputSchema,
  undoTransferInputSchema,
} from "./resolution-schemas";
import { markInstitutionStatus, retractInstitutionStatus } from "./resolution-service";
import { createSettlementRepository } from "./settlement-repository";
import { settleInstitution, undoSettlement } from "./settlement-service";
import { createTransferRepository } from "./transfer-repository";
import { transferPositions, undoTransfer } from "./transfer-service";

function field(formData: FormData, name: string): string | undefined {
  const value = formData.get(name);
  return typeof value === "string" && value.trim() !== "" ? value.trim() : undefined;
}

const getToday = () => getBusinessDate({ now: new Date(), timeZone: getServerEnv().BUSINESS_TIME_ZONE });

/** Marks an institution's status for the household. Exchange rates come as one field per currency. */
export async function markInstitutionStatusAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const context = await getRequestTenantContext();
  if (!context.ok) return { ok: false, code: context.error.code };
  const { formatLocale } = getLocaleFromForm(formData);
  const exchangeRates: { base: string; quote: string | undefined; rate: string }[] = [];
  for (const base of formData.getAll("rateCurrency")) {
    if (typeof base !== "string") continue;
    const raw = field(formData, `rate-${base}`);
    if (raw === undefined) continue;
    const rate = parseLocalizedDecimal(raw, formatLocale);
    if (rate === undefined) return { ok: false, code: "invalid_amount" };
    exchangeRates.push({ base, quote: field(formData, "quoteCurrency"), rate });
  }
  const input = markInstitutionStatusInputSchema.safeParse({
    institutionId: field(formData, "institutionId"),
    status: field(formData, "status"),
    effectiveDate: field(formData, "effectiveDate"),
    note: field(formData, "note"),
    acquirerInstitutionId: field(formData, "acquirerInstitutionId"),
    exchangeRates,
  });
  if (!input.success) return { ok: false, code: "invalid_request" };
  const db = getDatabase();
  const marked = await markInstitutionStatus(context.value, input.data, {
    institutions: createInstitutionRepository(db),
    resolutions: createResolutionRepository(db),
    asOf: getBusinessDate({ now: new Date(), timeZone: getServerEnv().BUSINESS_TIME_ZONE }),
  });
  if (!marked.ok) return { ok: false, code: marked.error.code };
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Undoes one of the household's own markings. */
export async function retractInstitutionStatusAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const context = await getRequestTenantContext();
  if (!context.ok) return { ok: false, code: context.error.code };
  const input = retractInstitutionStatusInputSchema.safeParse({ eventId: field(formData, "eventId") });
  if (!input.success) return { ok: false, code: "invalid_request" };
  const resolutions = createResolutionRepository(getDatabase());
  const retracted = await retractInstitutionStatus(context.value, input.data.eventId, resolutions);
  if (!retracted.ok) return { ok: false, code: retracted.error.code };
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Confirms how a failure split the household's money. Amounts come as three fields per person and currency. */
export async function settleInstitutionAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const context = await getRequestTenantContext();
  if (!context.ok) return { ok: false, code: context.error.code };
  const { locale, formatLocale } = getLocaleFromForm(formData);
  const shares: Record<string, string | undefined>[] = [];
  for (const key of formData.getAll("share")) {
    if (typeof key !== "string") continue;
    const [householdMemberId, currency] = key.split("/");
    const [insured, netted, claim] = ["insured", "netted", "claim"].map((bucket) =>
      parseLocalizedDecimal(field(formData, `${bucket}-${key}`) ?? "0", formatLocale),
    );
    if (insured === undefined || netted === undefined || claim === undefined) {
      return { ok: false, code: "invalid_amount" };
    }
    shares.push({ householdMemberId, currency, insured, netted, claim });
  }
  const input = settleInstitutionInputSchema.safeParse({
    institutionId: field(formData, "institutionId"),
    positionIds: formData.getAll("positionId"),
    shares,
  });
  if (!input.success) return { ok: false, code: "invalid_request" };
  const db = getDatabase();
  const t = await getTranslations({ locale, namespace: "settlement.names" });
  const asOf = getBusinessDate({ now: new Date(), timeZone: getServerEnv().BUSINESS_TIME_ZONE });
  const settled = await settleInstitution(context.value, input.data, {
    ...createCoverageDependencies(db, asOf),
    settlements: createSettlementRepository(db),
    getLabels: (institution) => ({
      accountName: t("account", { institution }),
      insuredClaim: t("insured"),
      uncoveredClaim: t("uncovered"),
    }),
  });
  if (!settled.ok) return { ok: false, code: settled.error.code };
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Undoes a settlement. */
export async function undoSettlementAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const context = await getRequestTenantContext();
  if (!context.ok) return { ok: false, code: context.error.code };
  const input = undoSettlementInputSchema.safeParse({ settlementId: field(formData, "settlementId") });
  if (!input.success) return { ok: false, code: "invalid_request" };
  const settlements = createSettlementRepository(getDatabase());
  const undone = await undoSettlement(context.value, input.data.settlementId, settlements);
  if (!undone.ok) return { ok: false, code: undone.error.code };
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Records money received for a claim. */
export async function recordClaimPaymentAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const context = await getRequestTenantContext();
  if (!context.ok) return { ok: false, code: context.error.code };
  const { formatLocale } = getLocaleFromForm(formData);
  const amount = parseLocalizedDecimal(field(formData, "amount") ?? "", formatLocale);
  if (amount === undefined) return { ok: false, code: "invalid_amount" };
  const input = recordClaimPaymentInputSchema.safeParse({
    settlementId: field(formData, "settlementId"),
    householdMemberId: field(formData, "householdMemberId"),
    currency: field(formData, "currency"),
    kind: field(formData, "kind"),
    receivedOn: field(formData, "receivedOn"),
    amount,
    depositToPositionId: field(formData, "depositToPositionId"),
  });
  if (!input.success) return { ok: false, code: "invalid_request" };
  const db = getDatabase();
  const outcome = await recordClaimPayment(context.value, input.data, {
    settlements: createSettlementRepository(db),
    balances: createBalanceRepository(db),
    resolutions: createResolutionRepository(db),
    asOf: getToday(),
  });
  if (!outcome.ok) return { ok: false, code: outcome.error.code };
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Undoes a payment recorded for a claim. */
export async function undoClaimPaymentAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const context = await getRequestTenantContext();
  if (!context.ok) return { ok: false, code: context.error.code };
  const input = undoClaimPaymentInputSchema.safeParse({
    settlementId: field(formData, "settlementId"),
    activityId: field(formData, "activityId"),
  });
  if (!input.success) return { ok: false, code: "invalid_request" };
  const outcome = await undoClaimPayment(context.value, input.data, {
    settlements: createSettlementRepository(getDatabase()),
    asOf: getToday(),
  });
  if (!outcome.ok) return { ok: false, code: outcome.error.code };
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Sets how much of a claim a person expects to recover; an empty amount removes the estimate. */
export async function setExpectedRecoveryAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const context = await getRequestTenantContext();
  if (!context.ok) return { ok: false, code: context.error.code };
  const { formatLocale } = getLocaleFromForm(formData);
  const raw = field(formData, "expected");
  const expected = raw === undefined ? null : parseLocalizedDecimal(raw, formatLocale);
  if (expected === undefined) return { ok: false, code: "invalid_amount" };
  const input = setExpectedRecoveryInputSchema.safeParse({
    settlementId: field(formData, "settlementId"),
    householdMemberId: field(formData, "householdMemberId"),
    currency: field(formData, "currency"),
    expected,
  });
  if (!input.success) return { ok: false, code: "invalid_request" };
  const outcome = await setExpectedRecovery(context.value, input.data, {
    settlements: createSettlementRepository(getDatabase()),
    asOf: getToday(),
  });
  if (!outcome.ok) return { ok: false, code: outcome.error.code };
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Adds a payout stage for the household only. */
export async function addPayoutStageAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const context = await getRequestTenantContext();
  if (!context.ok) return { ok: false, code: context.error.code };
  const { formatLocale } = getLocaleFromForm(formData);
  const cumulativeCeiling = parseLocalizedDecimal(field(formData, "cumulativeCeiling") ?? "", formatLocale);
  const rawMaximum = field(formData, "maximumBalance");
  const maximumBalance =
    rawMaximum === undefined ? undefined : parseLocalizedDecimal(rawMaximum, formatLocale);
  if (cumulativeCeiling === undefined || (rawMaximum !== undefined && maximumBalance === undefined)) {
    return { ok: false, code: "invalid_amount" };
  }
  const input = addPayoutStageInputSchema.safeParse({
    institutionId: field(formData, "institutionId"),
    payableOn: field(formData, "payableOn"),
    currency: field(formData, "currency"),
    cumulativeCeiling,
    maximumBalance,
    debtTreatment: field(formData, "debtTreatment"),
    note: field(formData, "note"),
  });
  if (!input.success) return { ok: false, code: "invalid_request" };
  const db = getDatabase();
  const outcome = await addPayoutStage(context.value, input.data, {
    stages: createPayoutStageRepository(db),
    resolutions: createResolutionRepository(db),
    asOf: getToday(),
  });
  if (!outcome.ok) return { ok: false, code: outcome.error.code };
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Removes one of the household's own stages. */
export async function removePayoutStageAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const context = await getRequestTenantContext();
  if (!context.ok) return { ok: false, code: context.error.code };
  const input = removePayoutStageInputSchema.safeParse({ stageId: field(formData, "stageId") });
  if (!input.success) return { ok: false, code: "invalid_request" };
  const stages = createPayoutStageRepository(getDatabase());
  const outcome = await removePayoutStage(context.value, input.data.stageId, stages);
  if (!outcome.ok) return { ok: false, code: outcome.error.code };
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Moves what a person is owed to an acquirer. `destination` is `new_savings`, `same_terms/<id>` or `existing/<id>`. */
export async function transferClaimAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const context = await getRequestTenantContext();
  if (!context.ok) return { ok: false, code: context.error.code };
  const { locale, formatLocale } = getLocaleFromForm(formData);
  const amount = parseLocalizedDecimal(field(formData, "amount") ?? "", formatLocale);
  if (amount === undefined) return { ok: false, code: "invalid_amount" };
  const [type, positionId] = field(formData, "destination")?.split("/") ?? [];
  const input = transferClaimInputSchema.safeParse({
    settlementId: field(formData, "settlementId"),
    householdMemberId: field(formData, "householdMemberId"),
    currency: field(formData, "currency"),
    receivedOn: field(formData, "receivedOn"),
    amount,
    acquirerInstitutionId: field(formData, "acquirerInstitutionId"),
    destination: { type, positionId },
  });
  if (!input.success) return { ok: false, code: "invalid_request" };
  const db = getDatabase();
  const t = await getTranslations({ locale, namespace: "instrumentTypes" });
  const outcome = await transferClaim(context.value, input.data, {
    settlements: createSettlementRepository(db),
    balances: createBalanceRepository(db),
    resolutions: createResolutionRepository(db),
    institutions: createInstitutionRepository(db),
    deposits: createDepositRepository(db),
    cashflows: createCashflowRepository(db),
    loadCalendar: (reference) => findBusinessDayCalendar(db, reference),
    savingsName: t("savings_account"),
    asOf: getToday(),
  });
  if (!outcome.ok) return { ok: false, code: outcome.error.code };
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Moves whole products to an acquirer. */
export async function transferPositionsAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const context = await getRequestTenantContext();
  if (!context.ok) return { ok: false, code: context.error.code };
  const input = transferPositionsInputSchema.safeParse({
    institutionId: field(formData, "institutionId"),
    acquirerInstitutionId: field(formData, "acquirerInstitutionId"),
    transferredOn: field(formData, "transferredOn"),
    positionIds: formData.getAll("positionId"),
  });
  if (!input.success) return { ok: false, code: "invalid_request" };
  const db = getDatabase();
  const outcome = await transferPositions(context.value, input.data, {
    transfers: createTransferRepository(db),
    institutions: createInstitutionRepository(db),
    resolutions: createResolutionRepository(db),
    asOf: getToday(),
  });
  if (!outcome.ok) return { ok: false, code: outcome.error.code };
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Puts a moved product back at the failed institution. */
export async function undoTransferAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const context = await getRequestTenantContext();
  if (!context.ok) return { ok: false, code: context.error.code };
  const input = undoTransferInputSchema.safeParse({ positionId: field(formData, "positionId") });
  if (!input.success) return { ok: false, code: "invalid_request" };
  const transfers = createTransferRepository(getDatabase());
  const outcome = await undoTransfer(context.value, input.data.positionId, transfers);
  if (!outcome.ok) return { ok: false, code: outcome.error.code };
  revalidatePath("/", "layout");
  return { ok: true };
}
