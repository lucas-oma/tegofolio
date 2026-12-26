// SPDX-License-Identifier: AGPL-3.0-only
import {
  createMoney,
  parseCurrencyCode,
  parseIsoDate,
  type CurrencyCode,
  type IsoDate,
  type Money,
  type TenantId,
} from "@tego/core";
import {
  accountOwners,
  accounts,
  activities,
  holdingsSnapshots,
  householdMembers,
  institutions,
  instruments,
  positions,
  resolutionSettlements,
  resolutionSettlementShares,
  type Database,
} from "@tego/db";
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";

import { groupBy } from "../../server/group-by";

/** One person's part of a settlement, in one currency. */
export type SettledShare = {
  readonly householdMemberId: string;
  readonly ownerName: string;
  readonly currency: CurrencyCode;
  readonly insured: Money;
  readonly netted: Money;
  readonly claim: Money;
};

/** A settlement that counts. */
export type Settlement = {
  readonly settlementId: string;
  readonly institutionId: string;
  readonly institutionName: string;
  readonly resolutionDate: IsoDate;
  readonly shares: readonly SettledShare[];
  /** What it closed, by name. */
  readonly closed: readonly {
    readonly positionId: string;
    readonly name: string;
    /** Whether it has its own page (deposits valued from their terms). */
    readonly hasPage: boolean;
  }[];
};

/** Which part of a failed institution's money a claim is for. */
export type ClaimKind = "insured" | "uncovered";

export type NewSettlement = {
  readonly institutionId: string;
  readonly resolutionDate: IsoDate;
  readonly rules: { readonly schemeId: string; readonly rulesHash: string } | undefined;
  readonly shares: readonly Omit<SettledShare, "ownerName">[];
  /** Deposits, bonds and debts to close. */
  readonly closingPositionIds: readonly string[];
  /** For each person, an account of their own with their claims and what's left of their debts. */
  readonly openings: readonly {
    readonly householdMemberId: string;
    readonly accountName: string;
    readonly claims: readonly {
      readonly kind: ClaimKind;
      readonly name: string;
      /** What it counts for in net worth, not its face amount. */
      readonly value: Money;
    }[];
    readonly debts: readonly {
      readonly fromPositionId: string;
      readonly amount: Money;
      readonly overdue: Money;
    }[];
  }[];
  readonly confirmedBy: string;
};

/** Settlements of failures (ADR-0028 §4), scoped to one household. */
export function createSettlementRepository(db: Database) {
  return {
    /** Settlements that count, by institution name. */
    async listSettlements(tenantId: TenantId): Promise<Settlement[]> {
      const rows = await db
        .select({ settlement: resolutionSettlements, institutionName: institutions.name })
        .from(resolutionSettlements)
        .innerJoin(institutions, eq(resolutionSettlements.institutionId, institutions.id))
        .where(and(eq(resolutionSettlements.tenantId, tenantId), isNull(resolutionSettlements.undoneAt)))
        .orderBy(asc(institutions.name));
      if (rows.length === 0) return [];
      const ids = rows.map(({ settlement }) => settlement.id);
      const shares = await db
        .select({ share: resolutionSettlementShares, ownerName: householdMembers.displayName })
        .from(resolutionSettlementShares)
        .innerJoin(householdMembers, eq(resolutionSettlementShares.householdMemberId, householdMembers.id))
        .where(
          and(
            eq(resolutionSettlementShares.tenantId, tenantId),
            inArray(resolutionSettlementShares.settlementId, ids),
          ),
        )
        .orderBy(asc(householdMembers.createdAt), asc(resolutionSettlementShares.currency));
      const closed = await db
        .select({
          settlementId: positions.closedBySettlementId,
          positionId: positions.id,
          name: instruments.name,
          valuationMode: instruments.valuationMode,
        })
        .from(positions)
        .innerJoin(instruments, eq(positions.instrumentId, instruments.id))
        .where(and(eq(positions.tenantId, tenantId), inArray(positions.closedBySettlementId, ids)))
        .orderBy(asc(instruments.name));
      return rows.map(({ settlement, institutionName }) => {
        const resolutionDate = parseIsoDate(settlement.resolutionDate);
        if (!resolutionDate.ok) throw new Error(`Settlement ${settlement.id} has an invalid date`);
        return {
          settlementId: settlement.id,
          institutionId: settlement.institutionId,
          institutionName,
          resolutionDate: resolutionDate.value,
          shares: shares.flatMap(({ share, ownerName }) => {
            const currency = parseCurrencyCode(share.currency);
            if (share.settlementId !== settlement.id || !currency.ok) return [];
            return [
              {
                householdMemberId: share.householdMemberId,
                ownerName,
                currency: currency.value,
                insured: createMoney(share.insuredAmount, currency.value),
                netted: createMoney(share.nettedAmount, currency.value),
                claim: createMoney(share.claimAmount, currency.value),
              },
            ];
          }),
          closed: closed
            .filter(({ settlementId }) => settlementId === settlement.id)
            .map(({ positionId, name, valuationMode }) => ({
              positionId,
              name,
              hasPage: valuationMode === "accrual",
            })),
        };
      });
    },

    /**
     * Closes the positions on the resolution date and opens each person's claims and remaining debts, in one
     * transaction. Nothing is written if the institution is already settled or a position changed meanwhile.
     */
    async settle(
      tenantId: TenantId,
      input: NewSettlement,
    ): Promise<{ readonly settlementId: string } | "already_settled" | "settlement_outdated"> {
      const { institutionId, resolutionDate, closingPositionIds } = input;
      return db.transaction(async (transaction) => {
        const closing = await transaction
          .select({ id: positions.id, instrument: instruments })
          .from(positions)
          .innerJoin(instruments, eq(positions.instrumentId, instruments.id))
          .where(
            and(
              eq(positions.tenantId, tenantId),
              inArray(positions.id, [...closingPositionIds]),
              isNull(positions.deletedAt),
              isNull(positions.closedOn),
            ),
          )
          .orderBy(asc(positions.id))
          .for("update", { of: positions });
        const [settlement] = await transaction
          .insert(resolutionSettlements)
          .values({
            tenantId,
            institutionId,
            resolutionDate,
            schemeId: input.rules?.schemeId ?? null,
            rulesHash: input.rules?.rulesHash ?? null,
            confirmedBy: input.confirmedBy,
          })
          .onConflictDoNothing()
          .returning({ id: resolutionSettlements.id });
        if (settlement === undefined) return "already_settled";
        if (closing.length !== closingPositionIds.length) {
          await transaction.delete(resolutionSettlements).where(eq(resolutionSettlements.id, settlement.id));
          return "settlement_outdated";
        }

        if (input.shares.length > 0) {
          await transaction.insert(resolutionSettlementShares).values(
            input.shares.map(({ householdMemberId, currency, insured, netted, claim }) => ({
              tenantId,
              settlementId: settlement.id,
              householdMemberId,
              currency,
              insuredAmount: insured.amount.toFixed(),
              nettedAmount: netted.amount.toFixed(),
              claimAmount: claim.amount.toFixed(),
            })),
          );
        }
        await transaction
          .update(positions)
          .set({
            // A product added later than the failure can't close before it opened.
            closedOn: sql`greatest(${positions.openedOn}, ${resolutionDate}::date)`,
            closedBySettlementId: settlement.id,
          })
          .where(and(eq(positions.tenantId, tenantId), inArray(positions.id, [...closingPositionIds])));

        const open = async (
          accountId: string,
          instrument: typeof instruments.$inferInsert,
          balance: { readonly amount: Money; readonly overdue: string | null },
        ): Promise<void> => {
          const [created] = await transaction
            .insert(instruments)
            .values(instrument)
            .returning({ id: instruments.id });
          if (created === undefined) throw new Error("Instrument insert returned no row");
          const [position] = await transaction
            .insert(positions)
            .values({
              tenantId,
              accountId,
              instrumentId: created.id,
              openedOn: resolutionDate,
              openedBySettlementId: settlement.id,
            })
            .returning({ id: positions.id });
          if (position === undefined) throw new Error("Position insert returned no row");
          await transaction.insert(holdingsSnapshots).values({
            tenantId,
            positionId: position.id,
            asOfDate: resolutionDate,
            principalAmount: balance.amount.amount.toFixed(),
            overdueAmount: balance.overdue,
            currency: balance.amount.currency,
          });
        };

        for (const { householdMemberId, accountName, claims, debts } of input.openings) {
          const [account] = await transaction
            .insert(accounts)
            .values({ tenantId, name: accountName, kind: "other", institutionId, trackingMode: "holdings" })
            .returning({ id: accounts.id });
          if (account === undefined) throw new Error("Account insert returned no row");
          await transaction
            .insert(accountOwners)
            .values({ tenantId, accountId: account.id, householdMemberId, shareType: "equal" });
          for (const { kind, name, value } of claims) {
            await open(
              account.id,
              {
                tenantId,
                instrumentType: "claim",
                name,
                currency: value.currency,
                issuerInstitutionId: institutionId,
                valuationMode: "manual_price",
                terms: { schemaVersion: 1, claimKind: kind },
              },
              { amount: value, overdue: null },
            );
          }
          for (const { fromPositionId, amount, overdue } of debts) {
            const previous = closing.find(({ id }) => id === fromPositionId)?.instrument;
            if (previous === undefined) throw new Error("The debt isn't being closed");
            const { instrumentType, aliasKey, aliasJurisdictionCode, name, currency } = previous;
            const { issuerInstitutionId, valuationMode, terms, termsVersion, maturityDate } = previous;
            await open(
              account.id,
              {
                tenantId,
                instrumentType,
                aliasKey,
                aliasJurisdictionCode,
                name,
                currency,
                issuerInstitutionId,
                valuationMode,
                terms,
                termsVersion,
                maturityDate,
              },
              { amount, overdue: overdue.amount.isZero() ? null : overdue.amount.toFixed() },
            );
          }
        }
        return { settlementId: settlement.id };
      });
    },

    /** Reopens what a settlement closed and removes what it opened. Not possible once a payment counts. */
    async undoSettlement(
      tenantId: TenantId,
      settlementId: string,
      undoneBy: string,
    ): Promise<"undone" | "not_found" | "settlement_has_payments"> {
      return db.transaction(async (transaction) => {
        const [settlement] = await transaction
          .select({ id: resolutionSettlements.id })
          .from(resolutionSettlements)
          .where(
            and(
              eq(resolutionSettlements.tenantId, tenantId),
              eq(resolutionSettlements.id, settlementId),
              isNull(resolutionSettlements.undoneAt),
            ),
          )
          .for("update");
        if (settlement === undefined) return "not_found";
        const opened = await transaction
          .select({ id: positions.id, accountId: positions.accountId })
          .from(positions)
          .where(and(eq(positions.tenantId, tenantId), eq(positions.openedBySettlementId, settlementId)))
          .for("update");
        const openedIds = opened.map(({ id }) => id);
        const accountIds = [...new Set(opened.map(({ accountId }) => accountId))];
        if (openedIds.length > 0) {
          const [payment] = await transaction
            .select({ id: activities.id })
            .from(activities)
            .where(
              and(
                eq(activities.tenantId, tenantId),
                inArray(activities.positionId, openedIds),
                isNull(activities.reversesActivityId),
                sql`not exists (select 1 from ${activities} as reversal where reversal.reverses_activity_id = ${activities.id})`,
              ),
            )
            .limit(1);
          if (payment !== undefined) return "settlement_has_payments";
          await transaction
            .update(positions)
            .set({ deletedAt: new Date() })
            .where(and(eq(positions.tenantId, tenantId), inArray(positions.id, openedIds)));
          // Its accounts go too, unless something else was added to them.
          const used = await transaction
            .select({ accountId: positions.accountId })
            .from(positions)
            .where(
              and(
                eq(positions.tenantId, tenantId),
                inArray(positions.accountId, accountIds),
                isNull(positions.deletedAt),
              ),
            );
          const unused = accountIds.filter((id) => !used.some(({ accountId }) => accountId === id));
          if (unused.length > 0) {
            await transaction
              .update(accounts)
              .set({ deletedAt: new Date() })
              .where(and(eq(accounts.tenantId, tenantId), inArray(accounts.id, unused)));
          }
        }
        await transaction
          .update(positions)
          .set({ closedOn: null, closedBySettlementId: null })
          .where(and(eq(positions.tenantId, tenantId), eq(positions.closedBySettlementId, settlementId)));
        await transaction
          .update(resolutionSettlements)
          .set({ undoneAt: new Date(), undoneBy })
          .where(
            and(eq(resolutionSettlements.tenantId, tenantId), eq(resolutionSettlements.id, settlementId)),
          );
        return "undone";
      });
    },
  };
}

export type SettlementRepository = ReturnType<typeof createSettlementRepository>;

/** Money per currency across the people of a settlement, without the zeros. */
export function sumSharesByCurrency(
  shares: readonly SettledShare[],
  bucket: "insured" | "netted" | "claim",
): readonly Money[] {
  return [...groupBy(shares, ({ currency }) => currency)]
    .map(([currency, group]) =>
      createMoney(
        group.reduce((sum, share) => sum.plus(share[bucket].amount), createMoney("0", currency).amount),
        currency,
      ),
    )
    .filter(({ amount }) => !amount.isZero());
}
