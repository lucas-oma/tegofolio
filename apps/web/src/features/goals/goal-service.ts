// SPDX-License-Identifier: AGPL-3.0-only
import {
  calculateGoalProgress,
  convertMoney,
  createExchangeRate,
  createMoney,
  Decimal,
  err,
  ok,
  type CurrencyCode,
  type GoalProgress,
  type Money,
  type Result,
} from "@tego/core";

import { type AppError } from "../../server/domain-error-mapping";
import { groupBy } from "../../server/group-by";
import { type TenantContext } from "../../server/tenant-context";
import { type AccountRepository } from "../accounts/account-repository";
import { getHouseholdCoverage, type CoverageDependencies } from "../insurance-coverage/coverage-service";
import { listNetWorthItems } from "../insurance-coverage/frozen-money";
import { sumPercentByAccount, type GoalRepository, type StoredGoal } from "./goal-repository";
import { type GoalInput } from "./goal-schemas";

export type GoalSummary = StoredGoal & {
  readonly accountNames: readonly { readonly name: string; readonly percent: Decimal }[];
  readonly result:
    | { readonly ok: true; readonly saved: Money; readonly progress: GoalProgress }
    | { readonly ok: false; readonly missingRates: readonly CurrencyCode[] };
};

export type GoalOverview = {
  readonly goals: readonly GoalSummary[];
  /** Products in the goals' accounts that don't count: frozen at a failed institution, or without a value. */
  readonly leftOut: readonly string[];
};

/**
 * The household's goals and how far they are, from today's values: the household's part of what's in each
 * account, times the percentage that counts (ADR-0041 §4). Debts in the account aren't subtracted.
 */
export async function getGoalOverview(
  context: TenantContext,
  dependencies: CoverageDependencies & {
    readonly goals: GoalRepository;
    readonly accounts: AccountRepository;
  },
): Promise<Result<GoalOverview, AppError>> {
  const { tenantId } = context;
  const { asOf, fxRates } = dependencies;
  const stored = await dependencies.goals.listGoals(tenantId);
  if (stored.length === 0) return ok({ goals: [], leftOut: [] });
  const evaluated = await getHouseholdCoverage(context, dependencies);
  if (!evaluated.ok) return evaluated;
  const coverage = evaluated.value;
  const names = new Map(
    (await dependencies.accounts.listAccounts(tenantId)).map(({ id, name }) => [id, name]),
  );

  const findAccountId = (positionId: string) => coverage.positions.get(positionId)?.accountId;
  const valuesByAccount = groupBy(
    listNetWorthItems(coverage).flatMap(({ value, isDebt, holding }) => {
      if (isDebt || holding === undefined || coverage.frozen.has(holding.positionId)) return [];
      const accountId = findAccountId(holding.positionId);
      return accountId === undefined ? [] : [{ accountId, value }];
    }),
    ({ accountId }) => accountId,
  );

  // Every pair is looked up once, for all goals.
  const rates = new Map<string, ReturnType<typeof createExchangeRate> | undefined>();
  const findRate = async (from: CurrencyCode, to: CurrencyCode) => {
    const key = `${from}/${to}`;
    if (!rates.has(key)) {
      const rate = await fxRates.findLatestRate(tenantId, from, to, { onOrBefore: asOf });
      rates.set(
        key,
        // Stored in either direction.
        rate === undefined
          ? undefined
          : rate.base === from
            ? createExchangeRate(from, to, rate.rate)
            : createExchangeRate(to, from, rate.rate),
      );
    }
    return rates.get(key);
  };

  const summaries: GoalSummary[] = [];
  for (const goal of stored) {
    const { target, targetDate, annualReturn } = goal;
    const { currency } = target;
    const missingRates = new Set<CurrencyCode>();
    let saved = new Decimal(0);
    for (const { accountId, percent } of goal.accounts) {
      for (const { value } of valuesByAccount.get(accountId) ?? []) {
        const part = createMoney(value.amount.times(percent).dividedBy(100), value.currency);
        if (part.currency === currency) {
          saved = saved.plus(part.amount);
          continue;
        }
        const rate = await findRate(part.currency, currency);
        const converted = rate === undefined ? undefined : convertMoney(part, { to: currency, rate });
        if (converted?.ok === true) saved = saved.plus(converted.value.amount);
        else missingRates.add(part.currency);
      }
    }
    summaries.push({
      ...goal,
      accountNames: goal.accounts.flatMap(({ accountId, percent }) => {
        const name = names.get(accountId);
        return name === undefined ? [] : [{ name, percent }];
      }),
      result:
        missingRates.size > 0
          ? { ok: false, missingRates: [...missingRates].sort() }
          : {
              ok: true,
              saved: createMoney(saved, currency),
              progress: calculateGoalProgress({
                target: target.amount,
                saved,
                asOf,
                targetDate,
                annualReturn,
              }),
            },
    });
  }

  const goalAccountIds = new Set(stored.flatMap((goal) => goal.accounts.map(({ accountId }) => accountId)));
  const uncounted = new Set([
    ...coverage.frozen.keys(),
    ...coverage.undetermined.flatMap(({ positionId, reason }) =>
      reason === "missing_value" ? [positionId] : [],
    ),
  ]);
  return ok({
    goals: summaries,
    leftOut: [...uncounted].flatMap((positionId) => {
      const position = coverage.positions.get(positionId);
      return position !== undefined &&
        position.instrument.instrumentType !== "liability" &&
        goalAccountIds.has(position.accountId)
        ? [position.instrument.name]
        : [];
    }),
  });
}

/** An account a goal can count, and how much of it other goals leave free. */
export type GoalAccountOption = {
  readonly accountId: string;
  readonly name: string;
  readonly institutionName: string | undefined;
  readonly freePercent: Decimal;
};

/** The accounts to choose from when adding a goal, or editing `goalId`. */
export async function listGoalAccountOptions(
  context: TenantContext,
  dependencies: { readonly goals: GoalRepository; readonly accounts: AccountRepository },
  goalId?: string,
): Promise<readonly GoalAccountOption[]> {
  const [stored, accounts] = await Promise.all([
    dependencies.goals.listGoals(context.tenantId),
    dependencies.accounts.listAccounts(context.tenantId),
  ]);
  const assigned = sumPercentByAccount(
    stored.filter(({ id }) => id !== goalId).flatMap((goal) => goal.accounts),
  );
  return accounts.map(({ id, name, institution }) => ({
    accountId: id,
    name,
    institutionName: institution?.name,
    freePercent: new Decimal(100).minus(assigned.get(id) ?? 0),
  }));
}

/** Adds a goal, or corrects it when `goalId` names one. */
export async function saveGoal(
  context: TenantContext,
  { goalId, input }: { readonly goalId?: string | undefined; readonly input: GoalInput },
  goals: GoalRepository,
): Promise<Result<void, AppError>> {
  const outcome = await goals.saveGoal(context.tenantId, goalId, input);
  return outcome === "saved" ? ok(undefined) : err({ code: outcome });
}

/** Deletes a goal. No account or money changes. */
export async function deleteGoal(
  context: TenantContext,
  { goalId }: { readonly goalId: string },
  goals: GoalRepository,
): Promise<Result<void, AppError>> {
  return (await goals.deleteGoal(context.tenantId, goalId)) ? ok(undefined) : err({ code: "not_found" });
}
