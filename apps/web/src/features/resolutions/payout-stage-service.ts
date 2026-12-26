// SPDX-License-Identifier: AGPL-3.0-only
import {
  calculateStagePayouts,
  convertWithRates,
  createMoney,
  err,
  multiplyMoney,
  ok,
  parseCurrencyCode,
  parseIsoDate,
  roundMoney,
  sumMoney,
  type IsoDate,
  type Money,
  type Result,
} from "@tego/core";

import { type AppError } from "../../server/domain-error-mapping";
import { type TenantContext } from "../../server/tenant-context";
import { type OwnerRepository } from "../accounts/owner-repository";
import { toCoverageOwners } from "../insurance-coverage/coverage-service";
import { type AnnouncedStage, type PayoutStageRepository } from "./payout-stage-repository";
import { type ResolutionRepository } from "./resolution-repository";
import { type AddPayoutStageInput } from "./resolution-schemas";
import { type Settlement, type SettlementRepository } from "./settlement-repository";

type StageDependencies = {
  readonly stages: PayoutStageRepository;
  readonly resolutions: ResolutionRepository;
  readonly asOf: IsoDate;
};

/** A stage, and how much each person should get in it, once the household confirmed the split. */
export type StageForHousehold = AnnouncedStage & {
  readonly payouts: readonly {
    readonly householdMemberId: string;
    readonly ownerName: string;
    /** `undefined` when it can't be worked out, e.g. without an exchange rate. */
    readonly amount: Money | undefined;
  }[];
};

/** The payout stages of an institution's failure, by date. They're a guide: payments never need one. */
export async function listPayoutStages(
  context: TenantContext,
  institutionId: string,
  settlement: Settlement | undefined,
  dependencies: StageDependencies & {
    readonly settlements: SettlementRepository;
    readonly owners: OwnerRepository;
  },
): Promise<readonly StageForHousehold[]> {
  const { tenantId } = context;
  const stages = await dependencies.stages.listStages(tenantId, institutionId);
  if (stages.length === 0 || settlement === undefined) {
    return stages.map((stage) => ({ ...stage, payouts: [] }));
  }
  const debts = await dependencies.settlements.listDebts(tenantId, settlement);
  const owners = await dependencies.owners.listAccountOwners(tenantId);
  const rates =
    (await dependencies.resolutions.listResolutions(tenantId, dependencies.asOf)).find(
      (resolution) => resolution.institutionId === institutionId,
    )?.exchangeRates ?? [];

  const people = settlement.shares.map((share) => {
    const { householdMemberId, ownerName, currency, insured, netted, claim } = share;
    const own = debts.flatMap((debt) => {
      const accountOwners = owners.filter(({ accountId }) => accountId === debt.accountId);
      const index = accountOwners.findIndex((owner) => owner.householdMemberId === householdMemberId);
      const fraction = toCoverageOwners(accountOwners)[index]?.shareFraction;
      const debtCurrency = parseCurrencyCode(debt.currency);
      if (fraction === undefined || !debtCurrency.ok) return [];
      const part = (amount: string) => multiplyMoney(createMoney(amount, debtCurrency.value), fraction);
      return [{ amount: part(debt.principalAmount), overdue: part(debt.overdueAmount ?? "0") }];
    });
    const overdue = own.map((debt) => convertWithRates(debt.overdue, currency, rates));
    const known = overdue.filter((amount) => amount !== undefined);
    const payouts = calculateStagePayouts(stages, {
      balance: sumMoney([insured, netted, claim], currency),
      owed: sumMoney([insured, claim], currency),
      hasDebts: own.some(({ amount }) => !amount.amount.isZero()),
      overdueDebt: known.length < overdue.length ? undefined : roundMoney(sumMoney(known, currency)),
    });
    return { householdMemberId, ownerName, payouts, currency };
  });
  return stages.map((stage, index) => ({
    ...stage,
    payouts: people
      .filter(({ currency }) => currency === stage.cumulativeCeiling.currency)
      .map(({ householdMemberId, ownerName, payouts }) => ({
        householdMemberId,
        ownerName,
        amount: payouts[index],
      })),
  }));
}

/** Adds a stage the household read about. Only it sees it, even on an official failure. */
export async function addPayoutStage(
  context: TenantContext,
  input: AddPayoutStageInput,
  { stages, resolutions, asOf }: StageDependencies,
): Promise<Result<void, AppError>> {
  const payableOn = parseIsoDate(input.payableOn);
  if (!payableOn.ok) return err({ code: "invalid_request" });
  const resolution = (await resolutions.listResolutions(context.tenantId, asOf)).find(
    ({ institutionId }) => institutionId === input.institutionId,
  );
  if (resolution === undefined) return err({ code: "not_found" });
  const toMoney = (amount: string): Money => roundMoney(createMoney(amount, input.currency));
  const cumulativeCeiling = toMoney(input.cumulativeCeiling);
  const maximumBalance = input.maximumBalance === undefined ? undefined : toMoney(input.maximumBalance);
  if ([cumulativeCeiling, maximumBalance].some((money) => money?.amount.isZero() === true)) {
    return err({ code: "invalid_request" });
  }
  const added = await stages.addOwnStage(context.tenantId, resolution.eventId, {
    payableOn: payableOn.value,
    cumulativeCeiling,
    maximumBalance,
    debtTreatment: input.debtTreatment,
    note: input.note,
  });
  return added ? ok(undefined) : err({ code: "not_found" });
}

/** Removes a stage the household added. */
export async function removePayoutStage(
  context: TenantContext,
  stageId: string,
  stages: PayoutStageRepository,
): Promise<Result<void, AppError>> {
  const removed = await stages.removeOwnStage(context.tenantId, stageId);
  return removed ? ok(undefined) : err({ code: "not_found" });
}
