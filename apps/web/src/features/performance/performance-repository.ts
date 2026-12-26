// SPDX-License-Identifier: AGPL-3.0-only
import { type TenantId } from "@tego/core";
import { accounts, instruments, positions, type Database } from "@tego/db";
import { and, asc, eq, inArray, isNull } from "drizzle-orm";

import { isNotTransferred } from "../fixed-income/is-not-transferred";
import { loadUnitHistories, type UnitHistory } from "../investments/unit-history";

/** Something whose payments or units are recorded, so what it earned can be worked out. */
export type EarningProduct = {
  readonly positionId: string;
  readonly accountId: string;
  readonly accountName: string;
  readonly name: string;
  readonly instrumentType: string;
  /** Only for what's held in units. */
  readonly units: UnitHistory | undefined;
};

/** Data for how the household's products did, scoped to one household. */
export function createPerformanceRepository(db: Database) {
  return {
    /** Deposits with terms and everything held in units, also what was closed or sold since. */
    async listEarningProducts(tenantId: TenantId): Promise<readonly EarningProduct[]> {
      const rows = await db
        .select({
          positionId: positions.id,
          accountId: accounts.id,
          accountName: accounts.name,
          name: instruments.name,
          instrumentType: instruments.instrumentType,
          valuationMode: instruments.valuationMode,
        })
        .from(positions)
        .innerJoin(instruments, eq(positions.instrumentId, instruments.id))
        .innerJoin(accounts, eq(positions.accountId, accounts.id))
        .where(
          and(
            eq(positions.tenantId, tenantId),
            isNull(positions.deletedAt),
            inArray(instruments.valuationMode, ["accrual", "market_price"]),
            isNotTransferred(),
          ),
        )
        .orderBy(asc(instruments.name), asc(positions.id));
      const histories = await loadUnitHistories(
        db,
        tenantId,
        rows.flatMap(({ valuationMode, positionId }) =>
          valuationMode === "market_price" ? [positionId] : [],
        ),
      );
      return rows.map(({ valuationMode: _valuationMode, ...row }) => ({
        ...row,
        units: histories.get(row.positionId),
      }));
    },
  };
}

export type PerformanceRepository = ReturnType<typeof createPerformanceRepository>;
