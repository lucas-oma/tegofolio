// SPDX-License-Identifier: AGPL-3.0-only
import { err, ok, type CurrencyCode, type IsoDate, type Result, type TenantId } from "@tego/core";
import { findBusinessDayCalendar, type Database } from "@tego/db";
import { DrizzleQueryError } from "drizzle-orm";

import { runInTransaction } from "../../server/api/run-in-transaction";
import { recordAuditEvent } from "../../server/audit/audit-repository";
import { type AppError } from "../../server/domain-error-mapping";
import { type TenantContext } from "../../server/tenant-context";
import { createAlertRepository } from "../alerts/alert-repository";
import { refreshAlerts } from "../alerts/alert-service";
import { createReturnsRepository } from "../fixed-income/returns-repository";
import { calculateReturnsByCurrency } from "../fixed-income/returns-service";
import { MAX_HOUSEHOLDS } from "../households/household-limits";
import { createHouseholdRepository } from "../households/household-repository";
import { type CoverageDependencies } from "../insurance-coverage/coverage-service";
import { createCoverageDependencies } from "../insurance-coverage/create-coverage-dependencies";
import { listStoppedDeposits } from "../resolutions/claim-payment-service";
import { createResolutionRepository } from "../resolutions/resolution-repository";
import { createSettlementRepository } from "../resolutions/settlement-repository";
import { parseCopy, serializeCopy } from "./copy-format";
import { createCopyRepository } from "./copy-repository";

/** A full copy of one of the person's households, as the text of a file (ADR-0040 §4). */
export async function downloadCopy(
  context: Pick<TenantContext, "userId">,
  tenantId: TenantId,
  { db, now }: { readonly db: Database; readonly now: Date },
): Promise<Result<{ readonly name: string; readonly text: string }, AppError>> {
  const { userId } = context;
  if ((await createHouseholdRepository(db).findMemberRole(tenantId, userId)) === undefined) {
    return err({ code: "not_found" });
  }
  const copy = await createCopyRepository(db).readHousehold(tenantId, userId, now);
  const text = serializeCopy(copy);
  // Better no file than one that can't be loaded the day it's needed.
  if (!parseCopy(text).ok) throw new Error("The copy couldn't be read back");
  await recordAuditEvent(db, { tenantId, userId, action: "household_copy_downloaded" });
  return ok({ name: copy.household.name, text });
}

/** Loads a copy as a new household. If anything is wrong, nothing stays. */
export async function loadCopy(
  context: Pick<TenantContext, "userId" | "userName">,
  text: string,
  options: { readonly db: Database; readonly asOf: IsoDate; readonly baseCurrency: CurrencyCode },
): Promise<Result<{ readonly tenantId: TenantId; readonly name: string }, AppError>> {
  const parsed = parseCopy(text);
  if (!parsed.ok) return parsed;
  const copy = parsed.value;
  const { userId, userName } = context;
  try {
    return await runInTransaction(options.db, async (transaction) => {
      const copies = createCopyRepository(transaction);
      const names = await copies.lockHouseholdNames(userId);
      if (names.length >= MAX_HOUSEHOLDS) return err({ code: "too_many_households" });
      const { ids: sharedIds, missing } = await copies.findShared(copy);
      if (missing.length > 0) return err({ code: "copy_needs_references", details: { missing } });
      const name = toFreeName(copy.household.name, names);
      const tenantId = await copies.writeHousehold(copy, { userId, name, sharedIds });
      await checkItOpens({ userId, userName, tenantId, role: "owner" }, transaction, options);
      return ok({ tenantId, name });
    });
  } catch (error) {
    if (isAboutTheFile(error)) return err({ code: "copy_invalid" });
    throw error;
  }
}

/**
 * Works out what the home page and the daily jobs do. Values that each fit but make no sense together would
 * fail here, instead of leaving a household that can't be opened. It also writes its alerts.
 */
async function checkItOpens(
  context: TenantContext,
  db: Database,
  { asOf, baseCurrency }: { readonly asOf: IsoDate; readonly baseCurrency: CurrencyCode },
): Promise<void> {
  const refreshed = await refreshAlerts(context, {
    ...readInTurn(createCoverageDependencies(db, asOf)),
    alerts: createAlertRepository(db),
    baseCurrency,
  });
  // Without an exchange rate it still opens: the page asks for it.
  if (!refreshed.ok && refreshed.error.code !== "missing_fx_rate") throw new UnreadableHousehold();
  const settlements = createSettlementRepository(db);
  const resolutions = createResolutionRepository(db);
  await calculateReturnsByCurrency(
    { tenantId: context.tenantId, asOf },
    {
      returns: createReturnsRepository(db),
      loadCalendar: (reference) => findBusinessDayCalendar(db, reference),
      frozen: await listStoppedDeposits(context, { settlements, resolutions, asOf }),
    },
  );
}

/** Coverage reads several things at once, but a transaction is one connection: here, one after another. */
function readInTurn(dependencies: CoverageDependencies): CoverageDependencies {
  let last: Promise<unknown> = Promise.resolve();
  const inTurn =
    <Input extends readonly unknown[], Output>(read: (...input: Input) => Promise<Output>) =>
    (...input: Input): Promise<Output> => {
      const next = last.then(() => read(...input));
      last = next.catch(() => undefined);
      return next;
    };
  const { balances, coverage, owners, coverageDetails, ownCoverages, loadRules } = dependencies;
  return {
    ...dependencies,
    balances: {
      ...balances,
      listPositionsWithLatestBalance: inTurn((tenantId: TenantId, day?: IsoDate) =>
        balances.listPositionsWithLatestBalance(tenantId, day),
      ),
    },
    coverage: {
      ...coverage,
      listAccounts: inTurn((tenantId: TenantId) => coverage.listAccounts(tenantId)),
      listInstitutions: inTurn((tenantId: TenantId) => coverage.listInstitutions(tenantId)),
    },
    owners: {
      ...owners,
      listAccountOwners: inTurn((tenantId: TenantId) => owners.listAccountOwners(tenantId)),
    },
    coverageDetails: {
      ...coverageDetails,
      listExclusions: inTurn((tenantId: TenantId) => coverageDetails.listExclusions(tenantId)),
    },
    ownCoverages: {
      ...ownCoverages,
      listOwnCoverages: inTurn((tenantId: TenantId) => ownCoverages.listOwnCoverages(tenantId)),
    },
    loadRules: inTurn(() => loadRules()),
  };
}

class UnreadableHousehold extends Error {}

/** Postgres' classes for a value it can't store and for a rule it breaks. */
const FILE_ERROR_CLASSES = ["22", "23"];

/** Whether loading failed because of what the file says, and not because the database wasn't available. */
function isAboutTheFile(error: unknown): boolean {
  if (!(error instanceof DrizzleQueryError)) return error instanceof Error && !("code" in error);
  const { cause } = error;
  const code = cause !== undefined && "code" in cause ? String(cause.code) : "";
  return FILE_ERROR_CLASSES.some((errorClass) => code.startsWith(errorClass));
}

/** The copy's name, with a number if the person already has one called that. */
function toFreeName(name: string, taken: readonly string[]): string {
  let free = name;
  for (let number = 2; taken.includes(free); number += 1) free = `${name} (${String(number)})`;
  return free;
}
