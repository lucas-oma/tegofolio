// SPDX-License-Identifier: AGPL-3.0-only
import { parseIsoDate, type IsoDate, type TenantId } from "@tego/core";
import { activities, instruments, positions, type Database } from "@tego/db";
import { and, eq, isNull } from "drizzle-orm";

/** What a rollover writes: the new deposit, and the matured one's money moving into it. */
export type NewRollover = {
  readonly maturedPositionId: string;
  /** Stored terms (`schemaVersion: 1`) of the new deposit, already validated. */
  readonly terms: Record<string, unknown>;
  readonly startDate: IsoDate;
  readonly maturityDate: IsoDate;
  /** Receipts on the matured deposit's payments, dated `startDate` (the money reinvested). */
  readonly receipts: readonly {
    readonly cashflowId: string;
    readonly type: "interest" | "redemption";
    readonly amount: string;
  }[];
  readonly createdBy: string;
};

/** Rollover data access, scoped to one household. */
export function createRolloverRepository(db: Database) {
  return {
    /** The deposit that renewed `positionId`, if any. */
    async findRenewal(
      tenantId: TenantId,
      positionId: string,
    ): Promise<{ readonly positionId: string; readonly openedOn: IsoDate } | undefined> {
      const [row] = await db
        .select({ positionId: positions.id, openedOn: positions.openedOn })
        .from(positions)
        .where(
          and(
            eq(positions.tenantId, tenantId),
            eq(positions.rolloverOfPositionId, positionId),
            isNull(positions.deletedAt),
          ),
        )
        .limit(1);
      if (row === undefined) return undefined;
      const openedOn = parseIsoDate(row.openedOn);
      if (!openedOn.ok) throw new Error(`Position ${row.positionId} has an invalid opening date`);
      return { positionId: row.positionId, openedOn: openedOn.value };
    },

    /** Previous deposits in the chain, newest first (the one `positionId` renewed, then the one before…). */
    async listChain(
      tenantId: TenantId,
      positionId: string,
    ): Promise<{ readonly positionId: string; readonly name: string }[]> {
      const chain: { positionId: string; name: string }[] = [];
      let current: string | null = positionId;
      for (let guard = 0; current !== null && guard < 100; guard += 1) {
        const [row] = await db
          .select({ previous: positions.rolloverOfPositionId, name: instruments.name })
          .from(positions)
          .innerJoin(instruments, eq(positions.instrumentId, instruments.id))
          .where(and(eq(positions.tenantId, tenantId), eq(positions.id, current)))
          .limit(1);
        if (row === undefined) break;
        if (current !== positionId) chain.push({ positionId: current, name: row.name });
        current = row.previous;
      }
      return chain;
    },

    /**
     * Creates the renewed deposit (same account, product and name) linked to the matured one, records the
     * reinvested money as received on the matured deposit, and closes it, in one transaction. Returns
     * `undefined` if the deposit was already renewed or isn't in the household.
     */
    async createRollover(tenantId: TenantId, input: NewRollover): Promise<string | undefined> {
      return db.transaction(async (transaction) => {
        const [matured] = await transaction
          .select({
            accountId: positions.accountId,
            depositPurpose: positions.depositPurpose,
            instrument: instruments,
          })
          .from(positions)
          .innerJoin(instruments, eq(positions.instrumentId, instruments.id))
          .where(
            and(
              eq(positions.tenantId, tenantId),
              eq(positions.id, input.maturedPositionId),
              isNull(positions.deletedAt),
              isNull(positions.closedOn),
            ),
          )
          .for("update")
          .limit(1);
        if (matured === undefined) return undefined;
        const [existing] = await transaction
          .select({ id: positions.id })
          .from(positions)
          .where(
            and(
              eq(positions.tenantId, tenantId),
              eq(positions.rolloverOfPositionId, input.maturedPositionId),
            ),
          )
          .limit(1);
        if (existing !== undefined) return undefined;

        const old = matured.instrument;
        const [instrument] = await transaction
          .insert(instruments)
          .values({
            tenantId,
            instrumentType: old.instrumentType,
            aliasKey: old.aliasKey,
            aliasJurisdictionCode: old.aliasJurisdictionCode,
            name: old.name,
            currency: old.currency,
            issuerInstitutionId: old.issuerInstitutionId,
            seniority: old.seniority,
            valuationMode: "accrual",
            terms: input.terms,
            startDate: input.startDate,
            maturityDate: input.maturityDate,
          })
          .returning({ id: instruments.id });
        if (instrument === undefined) throw new Error("Instrument insert returned no row");
        const [position] = await transaction
          .insert(positions)
          .values({
            tenantId,
            accountId: matured.accountId,
            instrumentId: instrument.id,
            openedOn: input.startDate,
            rolloverOfPositionId: input.maturedPositionId,
            depositPurpose: matured.depositPurpose,
          })
          .returning({ id: positions.id });
        if (position === undefined) throw new Error("Position insert returned no row");

        for (const receipt of input.receipts) {
          await transaction.insert(activities).values({
            tenantId,
            accountId: matured.accountId,
            positionId: input.maturedPositionId,
            type: receipt.type,
            activityDate: input.startDate,
            amount: receipt.amount,
            currency: old.currency,
            expectedCashflowId: receipt.cashflowId,
            note: "rollover",
            createdBy: input.createdBy,
          });
        }
        await transaction
          .update(positions)
          .set({ closedOn: input.startDate })
          .where(and(eq(positions.tenantId, tenantId), eq(positions.id, input.maturedPositionId)));
        return position.id;
      });
    },
  };
}

export type RolloverRepository = ReturnType<typeof createRolloverRepository>;
