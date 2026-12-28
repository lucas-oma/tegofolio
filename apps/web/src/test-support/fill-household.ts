// SPDX-License-Identifier: AGPL-3.0-only
import { parseIsoDate, type IsoDate, type Result } from "@tego/core";
import {
  accounts,
  alerts,
  alertSettings,
  contributions,
  depositorExclusions,
  fxRates,
  householdMembers,
  goalAccounts,
  goals,
  importTemplates,
  institutions,
  institutionStatusEvents,
  positions,
  resolutionEvents,
  resolutionExchangeRates,
  resolutionPayoutStages,
  retirementPlans,
  tenants,
  type Database,
} from "@tego/db";
import { and, eq, isNotNull } from "drizzle-orm";
import { v7 as uuidv7 } from "uuid";

import { createAccountRepository } from "../features/accounts/account-repository";
import { createBalanceRepository } from "../features/balances/balance-repository";
import { openExample } from "../features/example-household/example-service";
import { createCoverageRepository } from "../features/insurance-coverage/coverage-repository";
import { createInvestmentRepository } from "../features/investments/investment-repository";
import {
  addInvestmentInputSchema,
  recordInvestmentEntryInputSchema,
} from "../features/investments/investment-schemas";
import {
  addInvestment,
  recordInvestmentEntry,
  setPrice,
  undoInvestmentEntry,
} from "../features/investments/investment-service";
import { createOwnCoverageRepository } from "../features/own-coverage/own-coverage-repository";
import { ownCoverageInputSchema } from "../features/own-coverage/own-coverage-schemas";
import { addOwnCoverage } from "../features/own-coverage/own-coverage-service";
import { createResolutionRepository } from "../features/resolutions/resolution-repository";
import { type AppError } from "../server/domain-error-mapping";
import { type TenantContext } from "../server/tenant-context";

function toDate(value: string): IsoDate {
  const parsed = parseIsoDate(value);
  if (!parsed.ok) throw new Error(value);
  return parsed.value;
}

/** The day everything in a filled household is as of. */
export const FILLED_ON = toDate("2026-12-26");

const first = <Row>(rows: readonly Row[]): Row => {
  const [row] = rows;
  if (row === undefined) throw new Error("nothing to fill with");
  return row;
};

async function expectOk<Value>(result: Promise<Result<Value, AppError>>): Promise<Value> {
  const settled = await result;
  if (!settled.ok) throw new Error(settled.error.code);
  return settled.value;
}

/** A fund with prices, a purchase paid from the savings, and one that was undone. */
async function addFund(db: Database, context: TenantContext, accountId: string): Promise<void> {
  const investments = createInvestmentRepository(db);
  const balances = createBalanceRepository(db);
  const start = toDate("2026-06-01");
  const { positionId } = await expectOk(
    addInvestment(
      context,
      addInvestmentInputSchema.parse({
        accountId,
        instrumentType: "etf",
        name: "World fund",
        currency: "PYG",
        date: start,
        quantity: "10.5",
        cost: "1000000",
        price: "120000",
      }),
      { accounts: createAccountRepository(db), investments, asOf: FILLED_ON },
    ),
  );
  await expectOk(
    setPrice(context, { positionId, date: start, price: "100000" }, { investments, asOf: FILLED_ON }),
  );
  const savings = first(
    (await balances.listPositionsWithLatestBalance(context.tenantId)).filter(
      ({ instrument }) => instrument.name === "Everyday savings",
    ),
  );
  const buy = (date: string) =>
    expectOk(
      recordInvestmentEntry(
        context,
        recordInvestmentEntryInputSchema.parse({
          positionId,
          type: "buy",
          date,
          quantity: "2",
          amount: "230000",
          moneyPositionId: savings.positionId,
        }),
        { investments, balances, resolutions: createResolutionRepository(db), asOf: FILLED_ON },
      ),
    );
  await buy("2026-12-10");
  const { activityId } = await buy("2026-12-11");
  await expectOk(undoInvestmentEntry(context, { positionId, activityId }, { investments, asOf: FILLED_ON }));
}

/**
 * A real household with something in every table: the example's data, and what the example doesn't have. The
 * person ends up with it besides their own.
 */
export async function fillHousehold(db: Database, person: TenantContext): Promise<TenantContext> {
  const opened = await openExample(
    person,
    {
      jurisdictionCode: "py",
      language: "en",
      asOf: FILLED_ON,
      getLabels: (institution) => ({
        accountName: `Claims: ${institution}`,
        insuredClaim: "Insured",
        uncoveredClaim: "Uncovered",
      }),
    },
    db,
  );
  if (!opened.ok) throw new Error(opened.error.code);
  const { tenantId } = opened.value;
  const context: TenantContext = { ...person, tenantId };
  await db.update(tenants).set({ isExample: false, name: "Full" }).where(eq(tenants.id, tenantId));

  const date = "2026-12-01";
  const member = first(
    await db.select().from(householdMembers).where(eq(householdMembers.tenantId, tenantId)),
  );
  const account = first(
    await db
      .select()
      .from(accounts)
      .where(and(eq(accounts.tenantId, tenantId), isNotNull(accounts.institutionId))),
  );
  const position = first(await db.select().from(positions).where(eq(positions.tenantId, tenantId)));
  const institution = first(
    await db
      .insert(institutions)
      .values({ origin: "user", tenantId, jurisdictionCode: "py", name: "Mine", type: "bank" })
      .returning(),
  );
  // An account at a bank of the country's list, which every household shares.
  const [bank] = await db.select().from(institutions).where(eq(institutions.packKey, "citibank"));
  await db.insert(accounts).values({ ...account, id: uuidv7(), name: "Listed", institutionId: bank?.id });
  // An account and a failure at an institution of its own, taken over by another of its own.
  await db.insert(accounts).values({ ...account, id: uuidv7(), name: "Own", institutionId: institution.id });
  const status = first(
    await db
      .insert(institutionStatusEvents)
      .values({ tenantId, institutionId: institution.id, status: "in_resolution", effectiveDate: date })
      .returning(),
  );
  const failure = first(
    await db
      .insert(resolutionEvents)
      .values({ tenantId, statusEventId: status.id, acquirerInstitutionId: institution.id })
      .returning(),
  );
  const currencies = { base: "USD", quote: "PYG", rate: "7000" };
  await db.insert(resolutionExchangeRates).values({ tenantId, resolutionEventId: failure.id, ...currencies });
  await db.insert(resolutionPayoutStages).values({
    tenantId,
    resolutionEventId: failure.id,
    payableOn: date,
    cumulativeCeiling: "1000",
    currency: "PYG",
  });
  await expectOk(
    addOwnCoverage(
      context,
      ownCoverageInputSchema.parse({
        name: "Policy",
        guarantorInstitutionId: institution.id,
        currency: "PYG",
        limit: "50000000",
        coveredPercent: "80",
        scope: "per_person_per_institution",
        coversInterest: true,
        instrumentTypes: ["savings_account", "time_deposit"],
        effectiveFrom: "2026-01-01",
        institutionIds: [institution.id],
        accountIds: [account.id],
        note: "Policy 7",
      }),
      { ownCoverages: createOwnCoverageRepository(db), coverage: createCoverageRepository(db) },
    ),
  );
  await db.insert(depositorExclusions).values({
    tenantId,
    householdMemberId: member.id,
    institutionId: institution.id,
    exclusion: "related_parties",
  });
  await db
    .insert(fxRates)
    .values({ origin: "manual", source: "manual", tenantId, rateDate: date, ...currencies })
    .onConflictDoNothing();
  await addFund(db, context, account.id);
  await db.insert(alerts).values({
    tenantId,
    rule: "institution_concentration",
    dedupeKey: "test",
    institutionId: institution.id,
    householdMemberId: member.id,
    positionId: position.id,
    openedOn: date,
  });
  await db.insert(alertSettings).values({ tenantId }).onConflictDoNothing();
  const goal = first(
    await db
      .insert(goals)
      .values({
        tenantId,
        name: "House",
        targetAmount: "500000000",
        currency: "PYG",
        targetDate: "2030-12-31",
        annualReturn: "0.06",
      })
      .returning(),
  );
  await db.insert(goalAccounts).values({ tenantId, goalId: goal.id, accountId: account.id, percent: "60" });
  await db.insert(retirementPlans).values({
    tenantId,
    retirementYear: 2047,
    lastYear: 2080,
    currency: "PYG",
    yearlySpending: "120000000",
    yearlyIncome: "0",
    monthlySaving: "5000000",
    annualReturn: "0.08",
    annualVolatility: "0.12",
    inflation: "0.04",
  });
  await db.update(householdMembers).set({ birthYear: 1977 }).where(eq(householdMembers.id, member.id));
  await db.update(accounts).set({ planType: "roth_ira_us" }).where(eq(accounts.id, account.id));
  await db.insert(contributions).values({
    tenantId,
    accountId: account.id,
    householdMemberId: member.id,
    contributedOn: FILLED_ON,
    limitYear: 2026,
    amount: "1000",
    currency: "USD",
    note: "First one",
  });
  await db.insert(importTemplates).values({
    tenantId,
    name: "Bank",
    kind: "deposits",
    mapping: { columns: { name: "Nombre" }, fixed: {}, choices: {} },
  });
  return context;
}
