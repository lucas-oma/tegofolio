// SPDX-License-Identifier: AGPL-3.0-only
import {
  createMoney,
  evaluateAlertRules,
  findEffectiveStatusEvent,
  fromPercent,
  ok,
  parseCurrencyCode,
  type AlertFinding,
  type CurrencyCode,
  type Result,
} from "@tego/core";

import { type AppError } from "../../server/domain-error-mapping";
import { groupBy } from "../../server/group-by";
import { type TenantContext } from "../../server/tenant-context";
import {
  getHouseholdCoverage,
  type CoverageDependencies,
  type HouseholdCoverage,
} from "../insurance-coverage/coverage-service";
import { getExposureKey, getHouseholdExposure } from "../insurance-coverage/exposure-service";
import { isPaymentPaused } from "../resolutions/resolution-repository";
import { type AlertDraft, type AlertRepository } from "./alert-repository";
import { type SetAlertThresholdsInput } from "./alert-schemas";

export type AlertDependencies = CoverageDependencies & {
  readonly alerts: AlertRepository;
  readonly baseCurrency: CurrencyCode;
};

/**
 * Checks the alert rules against the household's current data and updates its alerts (ADR-0027 §4). Running
 * it again without changes does nothing, so pages and the daily job can both call it.
 */
export async function refreshAlerts(
  context: TenantContext,
  dependencies: AlertDependencies,
): Promise<Result<void, AppError>> {
  const { tenantId } = context;
  const { alerts, asOf } = dependencies;
  const coverage = await getHouseholdCoverage(context, dependencies);
  if (!coverage.ok) return coverage;
  const { holdings, institutions, undetermined } = coverage.value;
  const exposure = await getHouseholdExposure(context, coverage.value, dependencies);

  const institutionIds = [
    ...new Set(
      holdings.flatMap(({ issuer, holder }) =>
        [issuer, holder].flatMap((entry) => (entry === undefined ? [] : [entry.institutionId])),
      ),
    ),
  ];
  const events = groupBy(
    await alerts.listStatusEvents(tenantId, institutionIds),
    ({ institutionId }) => institutionId,
  );
  const missedPayments = (await alerts.listMissedPayments(tenantId)).flatMap((payment) => {
    if (isPaymentPaused(coverage.value.stopped, payment)) return [];
    const currency = parseCurrencyCode(payment.currency);
    return currency.ok ? [{ ...payment, amount: createMoney(payment.amount, currency.value) }] : [];
  });

  // A position without a value would make every share of net worth wrong.
  const isValueMissing = undetermined.some(({ reason }) => reason === "missing_value");
  const { findings, uncheckedRules } = evaluateAlertRules({
    // Once it failed, moving money out is no longer possible.
    units: institutions
      .filter(({ resolution }) => resolution === undefined)
      .flatMap(({ units }) => units.map((unit) => ({ ...unit, ownCovered: unit.own.covered }))),
    isCoverageComplete: undetermined.length === 0,
    exposure: exposure.ok && !isValueMissing ? exposure.value : undefined,
    statuses: [...events].flatMap(([institutionId, entries]) => {
      const effective = findEffectiveStatusEvent(
        entries.map(({ event }) => event),
        asOf,
      );
      return effective === undefined
        ? []
        : [{ institutionId, eventId: effective.eventId, status: effective.status }];
    }),
    correctedStatuses: (await alerts.listCorrectedStatuses(tenantId, asOf)).map(
      ({ institutionId, event }) => ({ institutionId, eventId: event.eventId, status: event.status }),
    ),
    missedPayments,
    thresholds: await alerts.findThresholds(tenantId),
  });
  await alerts.syncAlerts(
    tenantId,
    findings.map((finding) => toAlertDraft(finding, coverage.value)),
    { uncheckedRules, asOf },
  );
  return ok(undefined);
}

/** Sets the household's alert thresholds. */
export async function setAlertThresholds(
  context: TenantContext,
  input: SetAlertThresholdsInput,
  alerts: AlertRepository,
): Promise<Result<void, AppError>> {
  const toRate = (percent: string | null) => (percent === null ? undefined : fromPercent(percent));
  await alerts.saveThresholds(context.tenantId, {
    concentration: toRate(input.concentrationPercent),
    subordinated: toRate(input.subordinatedPercent),
  });
  return ok(undefined);
}

function toAlertDraft(finding: AlertFinding, coverage: HouseholdCoverage): AlertDraft {
  const { rule, dedupeKey, institutionKey, ownerId, positionId, amount, ownCovered, share, status } = finding;
  // A key is an institution's id, or its group's when the group counts as one.
  const institution = coverage.holdings
    .flatMap(({ issuer, holder }) => [issuer, holder])
    .find(
      (entry) =>
        entry !== undefined &&
        (entry.institutionId === institutionKey || getExposureKey(entry) === institutionKey),
    );
  return {
    rule,
    dedupeKey,
    // Status findings always name the institution itself, even one the household has since left.
    institutionId:
      rule === "institution_status" || rule === "institution_status_corrected"
        ? (institutionKey ?? null)
        : (institution?.institutionId ?? null),
    householdMemberId: ownerId ?? null,
    positionId: positionId ?? null,
    details: {
      ...(amount === undefined
        ? {}
        : { amount: { amount: amount.amount.toFixed(), currency: amount.currency } }),
      ...(ownCovered === undefined
        ? {}
        : { ownCovered: { amount: ownCovered.amount.toFixed(), currency: ownCovered.currency } }),
      ...(share === undefined ? {} : { share: share.toDecimalPlaces(4).toFixed() }),
      ...(status === undefined ? {} : { status }),
    },
  };
}
