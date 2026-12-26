// SPDX-License-Identifier: AGPL-3.0-only
import { type TenantId } from "@tego/core";
import {
  accounts,
  activities,
  holdingsSnapshots,
  institutions,
  instruments,
  positions,
  type Database,
} from "@tego/db";
import { and, asc, eq, isNull, ne, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

import { isNotTransferred } from "../fixed-income/is-not-transferred";

/** Export and import data access, scoped to one household. */
export function createDataTransferRepository(db: Database) {
  return {
    /** Every deposit valued from its terms, with its account, institution and whether it was renewed. */
    async listDepositsForExport(tenantId: TenantId) {
      const issuers = alias(institutions, "issuer");
      return db
        .select({
          positionId: positions.id,
          accountId: accounts.id,
          accountName: accounts.name,
          institutionName: institutions.name,
          issuerName: issuers.name,
          instrumentType: instruments.instrumentType,
          aliasKey: instruments.aliasKey,
          aliasJurisdictionCode: instruments.aliasJurisdictionCode,
          name: instruments.name,
          currency: instruments.currency,
          terms: instruments.terms,
          isRenewed: sql<boolean>`exists (select 1 from ${positions} as renewal where renewal.rollover_of_position_id = ${positions.id} and renewal.deleted_at is null)`,
        })
        .from(positions)
        .innerJoin(instruments, eq(positions.instrumentId, instruments.id))
        .innerJoin(accounts, eq(positions.accountId, accounts.id))
        .leftJoin(institutions, eq(accounts.institutionId, institutions.id))
        .leftJoin(issuers, eq(instruments.issuerInstitutionId, issuers.id))
        .where(
          and(
            eq(positions.tenantId, tenantId),
            isNull(positions.deletedAt),
            eq(instruments.valuationMode, "accrual"),
            isNotTransferred(),
          ),
        )
        .orderBy(asc(accounts.name), asc(instruments.name), asc(positions.openedOn));
    },

    /** Every balance recorded for products without terms, debts included, oldest first per product. */
    async listBalancesForExport(tenantId: TenantId) {
      const issuers = alias(institutions, "issuer");
      return db
        .select({
          accountName: accounts.name,
          institutionName: institutions.name,
          issuerName: issuers.name,
          instrumentType: instruments.instrumentType,
          aliasKey: instruments.aliasKey,
          aliasJurisdictionCode: instruments.aliasJurisdictionCode,
          name: instruments.name,
          currency: holdingsSnapshots.currency,
          asOfDate: holdingsSnapshots.asOfDate,
          principalAmount: holdingsSnapshots.principalAmount,
          quantity: holdingsSnapshots.quantity,
          accruedInterestAmount: holdingsSnapshots.accruedInterestAmount,
          overdueAmount: holdingsSnapshots.overdueAmount,
          terms: instruments.terms,
          maturityDate: instruments.maturityDate,
          closedOn: positions.closedOn,
        })
        .from(holdingsSnapshots)
        .innerJoin(positions, eq(holdingsSnapshots.positionId, positions.id))
        .innerJoin(instruments, eq(positions.instrumentId, instruments.id))
        .innerJoin(accounts, eq(positions.accountId, accounts.id))
        .leftJoin(institutions, eq(accounts.institutionId, institutions.id))
        .leftJoin(issuers, eq(instruments.issuerInstitutionId, issuers.id))
        .where(
          and(
            eq(holdingsSnapshots.tenantId, tenantId),
            isNull(positions.deletedAt),
            ne(instruments.valuationMode, "accrual"),
          ),
        )
        .orderBy(
          asc(accounts.name),
          asc(instruments.name),
          asc(positions.id),
          asc(holdingsSnapshots.asOfDate),
        );
    },

    /** The whole ledger, oldest first, with account and product names. Reversals point at what they correct. */
    async listActivitiesForExport(tenantId: TenantId) {
      return db
        .select({
          id: activities.id,
          date: activities.activityDate,
          accountName: accounts.name,
          depositName: instruments.name,
          type: activities.type,
          amount: activities.amount,
          quantity: activities.quantity,
          feeAmount: activities.feeAmount,
          currency: activities.currency,
          reversesActivityId: activities.reversesActivityId,
          note: activities.note,
        })
        .from(activities)
        .innerJoin(accounts, eq(activities.accountId, accounts.id))
        .leftJoin(positions, eq(activities.positionId, positions.id))
        .leftJoin(instruments, eq(positions.instrumentId, instruments.id))
        .where(eq(activities.tenantId, tenantId))
        .orderBy(asc(activities.activityDate), asc(activities.createdAt));
    },
  };
}

export type DataTransferRepository = ReturnType<typeof createDataTransferRepository>;
