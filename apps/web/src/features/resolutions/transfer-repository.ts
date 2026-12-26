// SPDX-License-Identifier: AGPL-3.0-only
import { parseIsoDate, type IsoDate, type TenantId } from "@tego/core";
import {
  accounts,
  activities,
  expectedCashflows,
  holdingsSnapshots,
  institutions,
  instruments,
  positions,
  type Database,
} from "@tego/db";
import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

import { openAcquirerAccount, removeTransferredPosition, type Transaction } from "./acquirer-accounts";

/** A product that moved from a failed institution to an acquirer. */
export type TransferredProduct = {
  /** The position at the acquirer. */
  readonly positionId: string;
  readonly name: string;
  readonly acquirerName: string;
  readonly transferredOn: IsoDate;
  /** The institution that failed. */
  readonly source: { readonly institutionId: string; readonly name: string };
  /** It came from what the person was owed, after the settlement, so it's undone as a payment. */
  readonly isFromClaim: boolean;
};

/** Products moved to an acquirer before a settlement (ADR-0028 §6), scoped to one household. */
export function createTransferRepository(db: Database) {
  return {
    /** Every open product that came from a failed institution, by name. */
    async listTransfers(tenantId: TenantId): Promise<TransferredProduct[]> {
      const source = alias(positions, "source");
      const sourceInstrument = alias(instruments, "source_instrument");
      const sourceAccount = alias(accounts, "source_account");
      const sourceInstitution = alias(institutions, "source_institution");
      const rows = await db
        .select({
          source: { institutionId: sourceInstitution.id, name: sourceInstitution.name },
          sourceType: sourceInstrument.instrumentType,
          positionId: positions.id,
          name: instruments.name,
          acquirerName: institutions.name,
          transferredOn: positions.openedOn,
        })
        .from(positions)
        .innerJoin(instruments, eq(positions.instrumentId, instruments.id))
        .innerJoin(accounts, eq(positions.accountId, accounts.id))
        .innerJoin(source, eq(positions.transferredFromPositionId, source.id))
        .innerJoin(sourceInstrument, eq(source.instrumentId, sourceInstrument.id))
        .innerJoin(sourceAccount, eq(source.accountId, sourceAccount.id))
        .innerJoin(
          institutions,
          sql`${institutions.id} = coalesce(${instruments.issuerInstitutionId}, ${accounts.institutionId})`,
        )
        .innerJoin(
          sourceInstitution,
          sql`${sourceInstitution.id} = coalesce(${sourceInstrument.issuerInstitutionId}, ${sourceAccount.institutionId})`,
        )
        .where(and(eq(positions.tenantId, tenantId), isNull(positions.deletedAt)))
        .orderBy(asc(instruments.name), asc(positions.id));
      return rows.map(({ sourceType, ...row }) => {
        const transferredOn = parseIsoDate(row.transferredOn);
        if (!transferredOn.ok) throw new Error(`Position ${row.positionId} has an invalid opening date`);
        return { ...row, transferredOn: transferredOn.value, isFromClaim: sourceType === "claim" };
      });
    },

    /** The position that goes on with `positionId` at an acquirer, if it moved. */
    async findTransferredTo(tenantId: TenantId, positionId: string): Promise<string | undefined> {
      const [row] = await db
        .select({ id: positions.id })
        .from(positions)
        .where(
          and(
            eq(positions.tenantId, tenantId),
            eq(positions.transferredFromPositionId, positionId),
            isNull(positions.deletedAt),
          ),
        )
        .limit(1);
      return row?.id;
    },

    /**
     * Moves open products to the acquirer in one transaction: each closes and goes on in a new position with
     * the same terms, latest balance and payments. `false`, changing nothing, if any isn't open any more.
     */
    async transferPositions(
      tenantId: TenantId,
      input: {
        readonly institutionId: string;
        readonly acquirerInstitutionId: string;
        readonly positionIds: readonly string[];
        readonly transferredOn: IsoDate;
      },
    ): Promise<boolean> {
      const { institutionId, acquirerInstitutionId, positionIds, transferredOn } = input;
      return db.transaction(async (transaction) => {
        const moving = await transaction
          .select({ position: positions, instrument: instruments, heldAt: accounts.institutionId })
          .from(positions)
          .innerJoin(instruments, eq(positions.instrumentId, instruments.id))
          .innerJoin(accounts, eq(positions.accountId, accounts.id))
          .where(
            and(
              eq(positions.tenantId, tenantId),
              inArray(positions.id, [...positionIds]),
              isNull(positions.deletedAt),
              isNull(positions.closedOn),
            ),
          )
          .orderBy(asc(positions.id))
          .for("update", { of: positions });
        if (moving.length !== positionIds.length) return false;

        for (const { position, instrument: old, heldAt } of moving) {
          const [instrument] = await transaction
            .insert(instruments)
            .values({
              tenantId,
              instrumentType: old.instrumentType,
              aliasKey: old.aliasKey,
              aliasJurisdictionCode: old.aliasJurisdictionCode,
              name: old.name,
              currency: old.currency,
              issuerInstitutionId: old.issuerInstitutionId === null ? null : acquirerInstitutionId,
              seniority: old.seniority,
              valuationMode: old.valuationMode,
              terms: old.terms,
              termsVersion: old.termsVersion,
              startDate: old.startDate,
              maturityDate: old.maturityDate,
            })
            .returning({ id: instruments.id });
          if (instrument === undefined) throw new Error("Instrument insert returned no row");
          // A bond kept at a broker stays there: only who owes it changes.
          const accountId =
            heldAt === institutionId
              ? await openAcquirerAccount(transaction, tenantId, {
                  sourceAccountId: position.accountId,
                  acquirerInstitutionId,
                  accountName: undefined,
                })
              : position.accountId;
          // A product added later than the transfer can't close before it opened.
          const movedOn = position.openedOn > transferredOn ? position.openedOn : transferredOn;
          const [moved] = await transaction
            .insert(positions)
            .values({
              tenantId,
              accountId,
              instrumentId: instrument.id,
              openedOn: movedOn,
              rolloverOfPositionId: position.rolloverOfPositionId,
              transferredFromPositionId: position.id,
              isSecondaryMarketAcquisition: position.isSecondaryMarketAcquisition,
              depositPurpose: position.depositPurpose,
              cashflowsReconciledOn: position.cashflowsReconciledOn,
            })
            .returning({ id: positions.id });
          if (moved === undefined) throw new Error("Position insert returned no row");

          const [latest] = await transaction
            .select()
            .from(holdingsSnapshots)
            .where(
              and(eq(holdingsSnapshots.tenantId, tenantId), eq(holdingsSnapshots.positionId, position.id)),
            )
            .orderBy(desc(holdingsSnapshots.asOfDate))
            .limit(1);
          if (latest !== undefined) {
            const { principalAmount, accruedInterestAmount, overdueAmount, currency, quantity } = latest;
            await transaction.insert(holdingsSnapshots).values({
              tenantId,
              positionId: moved.id,
              asOfDate: latest.asOfDate > movedOn ? latest.asOfDate : movedOn,
              principalAmount,
              accruedInterestAmount,
              overdueAmount,
              currency,
              quantity,
            });
          }
          await movePayments(transaction, tenantId, position.id, moved.id);
          await transaction
            .update(positions)
            .set({ closedOn: movedOn })
            .where(and(eq(positions.tenantId, tenantId), eq(positions.id, position.id)));
        }
        return true;
      });
    },

    /** Puts a moved product back as it was. Not possible once something was recorded on it at the acquirer. */
    async undoTransfer(
      tenantId: TenantId,
      positionId: string,
    ): Promise<"undone" | "position_not_found" | "transfer_in_use"> {
      return db.transaction(async (transaction) => {
        const [moved] = await transaction
          .select()
          .from(positions)
          .where(
            and(eq(positions.tenantId, tenantId), eq(positions.id, positionId), isNull(positions.deletedAt)),
          )
          .for("update");
        const sourceId = moved?.transferredFromPositionId ?? null;
        if (moved === undefined || sourceId === null) return "position_not_found";
        const [source] = await transaction
          .select({ type: instruments.instrumentType })
          .from(positions)
          .innerJoin(instruments, eq(positions.instrumentId, instruments.id))
          .where(and(eq(positions.tenantId, tenantId), eq(positions.id, sourceId)));
        // Money moved out of a claim is undone as a payment.
        if (source === undefined || source.type === "claim") return "position_not_found";
        const [entry] = await transaction
          .select({ id: activities.id })
          .from(activities)
          .where(
            and(
              eq(activities.tenantId, tenantId),
              eq(activities.positionId, positionId),
              isNull(activities.reversesActivityId),
              sql`not exists (select 1 from ${activities} as reversal where reversal.reverses_activity_id = ${activities.id})`,
            ),
          )
          .limit(1);
        if (moved.closedOn !== null || entry !== undefined) return "transfer_in_use";
        await movePayments(transaction, tenantId, positionId, sourceId);
        await removeTransferredPosition(transaction, tenantId, {
          positionId: moved.id,
          accountId: moved.accountId,
        });
        await transaction
          .update(positions)
          .set({ closedOn: null })
          .where(and(eq(positions.tenantId, tenantId), eq(positions.id, sourceId)));
        return "undone";
      });
    },
  };
}

/** The expected payments follow the money, so what was received and what's late carries on. */
async function movePayments(
  transaction: Transaction,
  tenantId: TenantId,
  from: string,
  to: string,
): Promise<void> {
  await transaction
    .update(expectedCashflows)
    .set({ positionId: to })
    .where(and(eq(expectedCashflows.tenantId, tenantId), eq(expectedCashflows.positionId, from)));
}

export type TransferRepository = ReturnType<typeof createTransferRepository>;
