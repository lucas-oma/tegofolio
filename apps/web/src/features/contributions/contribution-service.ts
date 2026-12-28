// SPDX-License-Identifier: AGPL-3.0-only
import {
  calculateContributionRoom,
  err,
  ok,
  type ContributionLimit,
  type ContributionRoom,
  type CurrencyCode,
  type IsoDate,
  type Result,
  type SourceReference,
} from "@tego/core";

import { type AppError } from "../../server/domain-error-mapping";
import { type TenantContext } from "../../server/tenant-context";
import { type OwnerRepository } from "../accounts/owner-repository";
import {
  type ContributionMember,
  type ContributionRepository,
  type PlanAccount,
  type StoredContribution,
} from "./contribution-repository";
import { type BirthYearInput, type ContributionInput, type PlanTypeInput } from "./contribution-schemas";

type Dependencies = {
  readonly contributions: ContributionRepository;
  /** Of the enabled packs. */
  readonly limits: readonly ContributionLimit[];
};

export type LimitUse = {
  readonly limitId: string;
  readonly member: ContributionMember;
  readonly currency: CurrencyCode;
  /** `undefined` when the limit of that year isn't known. */
  readonly room: ContributionRoom | undefined;
  readonly source: SourceReference | undefined;
  readonly entries: readonly (StoredContribution & { readonly accountName: string })[];
};

export type ContributionOverview = {
  /** Accounts with a limit. */
  readonly planAccounts: readonly PlanAccount[];
  readonly members: readonly ContributionMember[];
  /** Each person's use of each limit: the ones who own an account it covers, or put something in one. */
  readonly uses: readonly LimitUse[];
};

/** The years to choose from: this one, and earlier ones whose limits are known. */
export function listLimitYears(limits: readonly ContributionLimit[], asOf: IsoDate): number[] {
  const currentYear = Number(asOf.slice(0, 4));
  const known = limits.flatMap(({ years }) => years.map(({ year }) => year));
  return [...new Set([currentYear, ...known])].filter((year) => year <= currentYear).sort((a, b) => b - a);
}

const getCurrency = (limit: ContributionLimit) => limit.years[0]?.amount.currency;

/** How much of each limit every person has used in `year`. */
export async function getContributionOverview(
  context: TenantContext,
  year: number,
  { contributions, owners, limits }: Dependencies & { readonly owners: OwnerRepository },
): Promise<ContributionOverview> {
  const { tenantId } = context;
  const [accounts, members, entries, accountOwners] = await Promise.all([
    contributions.listPlanAccounts(tenantId),
    contributions.listMembers(tenantId),
    contributions.listContributions(tenantId, year),
    owners.listAccountOwners(tenantId),
  ]);
  const uses = limits.flatMap((limit) => {
    const currency = getCurrency(limit);
    const nameById = new Map(
      accounts.filter(({ planType }) => limit.planTypes.includes(planType)).map(({ id, name }) => [id, name]),
    );
    if (currency === undefined || nameById.size === 0) return [];
    return members.flatMap((member): LimitUse[] => {
      const own = entries.flatMap((entry) => {
        const accountName = nameById.get(entry.accountId);
        return accountName === undefined ||
          entry.householdMemberId !== member.id ||
          entry.currency !== currency
          ? []
          : [{ ...entry, accountName }];
      });
      const isOwner = accountOwners.some(
        ({ accountId, householdMemberId }) => householdMemberId === member.id && nameById.has(accountId),
      );
      if (!isOwner && own.length === 0) return [];
      const room = calculateContributionRoom({
        limit,
        year,
        birthYear: member.birthYear,
        contributions: own.map(({ amount }) => amount),
      });
      const source = limit.years.find((entry) => entry.year === year)?.source;
      return [{ limitId: limit.id, member, currency, room, source, entries: own }];
    });
  });
  const known = new Set(limits.flatMap(({ planTypes }) => planTypes));
  return { planAccounts: accounts.filter(({ planType }) => known.has(planType)), members, uses };
}

/** Says which kind of plan an account is, or that it's none. What was put in stays written down. */
export async function setPlanType(
  context: TenantContext,
  { accountId, planType }: PlanTypeInput,
  { contributions, limits }: Dependencies,
): Promise<Result<void, AppError>> {
  if (planType !== undefined && !limits.some(({ planTypes }) => planTypes.includes(planType))) {
    return err({ code: "invalid_request" });
  }
  const isSet = await contributions.setPlanType(context.tenantId, accountId, planType ?? null);
  return isSet ? ok(undefined) : err({ code: "account_not_found" });
}

/** Writes down what someone put in. It changes no balance. */
export async function addContribution(
  context: TenantContext,
  input: ContributionInput,
  { contributions, limits, asOf }: Dependencies & { readonly asOf: IsoDate },
): Promise<Result<void, AppError>> {
  if (input.contributedOn > asOf) return err({ code: "date_in_future" });
  const accounts = await contributions.listPlanAccounts(context.tenantId);
  const account = accounts.find(({ id }) => id === input.accountId);
  const limit = limits.find(({ planTypes }) => account !== undefined && planTypes.includes(account.planType));
  const currency = limit === undefined ? undefined : getCurrency(limit);
  if (currency === undefined) return err({ code: "account_not_found" });
  const outcome = await contributions.addContribution(context.tenantId, input, currency);
  return outcome === "added" ? ok(undefined) : err({ code: outcome });
}

export async function deleteContribution(
  context: TenantContext,
  contributionId: string,
  { contributions }: Pick<Dependencies, "contributions">,
): Promise<Result<void, AppError>> {
  const isDeleted = await contributions.deleteContribution(context.tenantId, contributionId);
  return isDeleted ? ok(undefined) : err({ code: "not_found" });
}

/** Saves the year someone was born, or forgets it. */
export async function setBirthYear(
  context: TenantContext,
  { householdMemberId, birthYear }: BirthYearInput,
  { contributions }: Pick<Dependencies, "contributions">,
): Promise<Result<void, AppError>> {
  const isSet = await contributions.setBirthYear(context.tenantId, householdMemberId, birthYear ?? null);
  return isSet ? ok(undefined) : err({ code: "not_found" });
}
