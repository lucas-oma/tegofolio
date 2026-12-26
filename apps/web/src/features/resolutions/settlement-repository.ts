// SPDX-License-Identifier: AGPL-3.0-only
import {
  addMoney,
  createMoney,
  Decimal,
  parseCurrencyCode,
  parseIsoDate,
  type ClaimPayment,
  type ClaimWriteDown,
  type CurrencyCode,
  type InstrumentType,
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
import { and, asc, desc, eq, gte, inArray, isNull, ne, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { z } from "zod";

import { openAcquirerAccount, removeTransferredPosition, type Transaction } from "./acquirer-accounts";

/** One person's part of a settlement, in one currency. */
export type SettledShare = {
  readonly householdMemberId: string;
  readonly ownerName: string;
  readonly currency: CurrencyCode;
  readonly insured: Money;
  readonly netted: Money;
  readonly claim: Money;
};

/** Money received for a claim. */
export type RecordedPayment = ClaimPayment & {
  readonly activityId: string;
  /** The product it arrived in, if the person said so. */
  readonly depositedIn: string | undefined;
};

/** A person's part of a settlement, with what happened to it since. */
export type SettledClaims = SettledShare & {
  /** `undefined` when that part was zero, so no claim was opened. */
  readonly insuredPosition: ClaimPosition | undefined;
  readonly uncoveredPosition: ClaimPosition | undefined;
  /** Those that count, oldest first. */
  readonly payments: readonly RecordedPayment[];
  readonly writeDowns: readonly (ClaimWriteDown & { readonly activityId: string })[];
};
export type ClaimPosition = { readonly positionId: string; readonly accountId: string };

/** A settlement that counts. */
export type Settlement = {
  readonly settlementId: string;
  readonly institutionId: string;
  readonly institutionName: string;
  readonly resolutionDate: IsoDate;
  readonly shares: readonly SettledClaims[];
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

/** The connection, or a transaction on it. */
type Executor = Pick<Database, "select">;

/** Settlements that count, by institution name. */
async function loadSettlements(
  executor: Executor,
  tenantId: TenantId,
  settlementId?: string,
): Promise<Settlement[]> {
  const rows = await executor
    .select({ settlement: resolutionSettlements, institutionName: institutions.name })
    .from(resolutionSettlements)
    .innerJoin(institutions, eq(resolutionSettlements.institutionId, institutions.id))
    .where(
      and(
        eq(resolutionSettlements.tenantId, tenantId),
        isNull(resolutionSettlements.undoneAt),
        settlementId === undefined ? undefined : eq(resolutionSettlements.id, settlementId),
      ),
    )
    .orderBy(asc(institutions.name));
  if (rows.length === 0) return [];
  const ids = rows.map(({ settlement }) => settlement.id);
  const shares = await executor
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
  const closed = await executor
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
  const claims = await loadClaims(executor, tenantId, ids);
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
            ...toSettledClaims(claims, share, currency.value),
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
}

type ClaimRow = {
  readonly settlementId: string | null;
  readonly positionId: string;
  readonly accountId: string;
  readonly currency: string;
  readonly kind: ClaimKind;
  readonly ownerId: string | undefined;
  readonly entries: readonly (typeof activities.$inferSelect)[];
  /** The product each payment arrived in, by the payment's id. */
  readonly depositedIn: ReadonlyMap<string, string>;
};

/** The claims settlements opened, with their owner and ledger entries. */
async function loadClaims(
  executor: Executor,
  tenantId: TenantId,
  settlementIds: readonly string[],
): Promise<readonly ClaimRow[]> {
  const rows = await executor
    .select({
      settlementId: positions.openedBySettlementId,
      positionId: positions.id,
      accountId: positions.accountId,
      currency: instruments.currency,
      terms: instruments.terms,
    })
    .from(positions)
    .innerJoin(instruments, eq(positions.instrumentId, instruments.id))
    .where(
      and(
        eq(positions.tenantId, tenantId),
        inArray(positions.openedBySettlementId, [...settlementIds]),
        eq(instruments.instrumentType, "claim"),
        isNull(positions.deletedAt),
      ),
    );
  if (rows.length === 0) return [];
  const owners = await executor
    .select({ accountId: accountOwners.accountId, memberId: accountOwners.householdMemberId })
    .from(accountOwners)
    .where(
      and(
        eq(accountOwners.tenantId, tenantId),
        inArray(
          accountOwners.accountId,
          rows.map(({ accountId }) => accountId),
        ),
      ),
    )
    // The settlement added its owner first.
    .orderBy(asc(accountOwners.createdAt), asc(accountOwners.id));
  const entries = await executor
    .select()
    .from(activities)
    .where(
      and(
        eq(activities.tenantId, tenantId),
        inArray(
          activities.positionId,
          rows.map(({ positionId }) => positionId),
        ),
      ),
    )
    .orderBy(asc(activities.activityDate), asc(activities.createdAt), asc(activities.id));
  const deposits =
    entries.length === 0
      ? []
      : await executor
          .select({ key: activities.idempotencyKey, name: instruments.name })
          .from(activities)
          .innerJoin(positions, eq(activities.positionId, positions.id))
          .innerJoin(instruments, eq(positions.instrumentId, instruments.id))
          .where(
            and(
              eq(activities.tenantId, tenantId),
              inArray(
                activities.idempotencyKey,
                entries.map(({ id }) => toDepositKey(id)),
              ),
            ),
          );
  const nameByKey = new Map(deposits.map(({ key, name }) => [key, name]));
  const depositedIn = new Map(
    entries.flatMap(({ id }) => {
      const name = nameByKey.get(toDepositKey(id));
      return name === undefined ? [] : [[id, name] as const];
    }),
  );
  return rows.map(({ terms, ...row }) => ({
    ...row,
    kind: claimTermsSchema.parse(terms).claimKind,
    ownerId: owners.find(({ accountId }) => accountId === row.accountId)?.memberId ?? undefined,
    entries: entries.filter(({ positionId }) => positionId === row.positionId),
    depositedIn,
  }));
}

const claimTermsSchema = z.object({ claimKind: z.enum(["insured", "uncovered"]) });

/** Links the money that arrived in a product to the payment it came from. */
const toDepositKey = (paymentId: string): string => `claim_payment:${paymentId}`;

function toSettledClaims(
  rows: readonly ClaimRow[],
  share: { readonly settlementId: string; readonly householdMemberId: string },
  currency: CurrencyCode,
): Omit<SettledClaims, keyof SettledShare> {
  const own = rows.filter(
    (row) =>
      row.settlementId === share.settlementId &&
      row.ownerId === share.householdMemberId &&
      row.currency === currency,
  );
  const find = (kind: ClaimKind): ClaimPosition | undefined => {
    const row = own.find((candidate) => candidate.kind === kind);
    return row === undefined ? undefined : { positionId: row.positionId, accountId: row.accountId };
  };
  const toDate = (value: string): IsoDate => {
    const date = parseIsoDate(value);
    if (!date.ok) throw new Error("A ledger entry has an invalid date");
    return date.value;
  };
  const entries = own.flatMap(({ entries: list }) => list);
  const reversals = new Map(
    entries.flatMap(({ reversesActivityId, activityDate }) =>
      reversesActivityId === null ? [] : [[reversesActivityId, toDate(activityDate)] as const],
    ),
  );
  const originals = entries.filter(({ reversesActivityId }) => reversesActivityId === null);
  return {
    insuredPosition: find("insured"),
    uncoveredPosition: find("uncovered"),
    payments: originals
      .flatMap(({ id, type, activityDate, amount }): RecordedPayment[] =>
        (type === "insurance_payout" || type === "claim_recovery" || type === "transfer_out") &&
        !reversals.has(id)
          ? [
              {
                activityId: id,
                kind: type,
                date: toDate(activityDate),
                amount: createMoney(amount, currency),
                depositedIn: own[0]?.depositedIn.get(id),
              },
            ]
          : [],
      )
      .sort((a, b) => a.date.localeCompare(b.date)),
    writeDowns: originals.flatMap(({ id, type, activityDate, amount }) =>
      type === "write_down"
        ? [
            {
              activityId: id,
              date: toDate(activityDate),
              amount: createMoney(amount, currency),
              reversedOn: reversals.get(id),
            },
          ]
        : [],
    ),
  };
}

/** What a change to a settlement's claims can write. Entries are never edited, only reversed. */
export type ClaimLedger = ReturnType<typeof createClaimLedger>;

function createClaimLedger(transaction: Transaction, tenantId: TenantId, createdBy: string) {
  const findLatestSnapshot = async (positionId: string) => {
    const [latest] = await transaction
      .select()
      .from(holdingsSnapshots)
      .where(and(eq(holdingsSnapshots.tenantId, tenantId), eq(holdingsSnapshots.positionId, positionId)))
      .orderBy(desc(holdingsSnapshots.asOfDate))
      .limit(1);
    return latest;
  };
  const saveBalance = async (positionId: string, asOfDate: string, balance: Money): Promise<void> => {
    await transaction
      .insert(holdingsSnapshots)
      .values({
        tenantId,
        positionId,
        asOfDate,
        principalAmount: balance.amount.toFixed(),
        currency: balance.currency,
      })
      .onConflictDoUpdate({
        target: [holdingsSnapshots.positionId, holdingsSnapshots.asOfDate],
        set: { principalAmount: sql`excluded.principal_amount` },
      });
  };

  /** The product a claim's money arrived in, when a transfer out of the claim opened it. */
  const findOpenedProduct = async (paymentId: string) => {
    const source = alias(positions, "source");
    const sourceInstrument = alias(instruments, "source_instrument");
    const [row] = await transaction
      .select({
        depositId: activities.id,
        positionId: positions.id,
        closedOn: positions.closedOn,
        valuationMode: instruments.valuationMode,
      })
      .from(activities)
      .innerJoin(positions, eq(activities.positionId, positions.id))
      .innerJoin(instruments, eq(positions.instrumentId, instruments.id))
      .innerJoin(source, eq(positions.transferredFromPositionId, source.id))
      .innerJoin(sourceInstrument, eq(source.instrumentId, sourceInstrument.id))
      .where(
        and(
          eq(activities.tenantId, tenantId),
          eq(activities.idempotencyKey, toDepositKey(paymentId)),
          eq(sourceInstrument.instrumentType, "claim"),
        ),
      )
      .limit(1);
    if (row === undefined) return undefined;
    const others = await transaction
      .select({ id: activities.id })
      .from(activities)
      .where(
        and(
          eq(activities.tenantId, tenantId),
          eq(activities.positionId, row.positionId),
          ne(activities.id, row.depositId),
          isNull(activities.reversesActivityId),
          isNotReversed(),
        ),
      )
      .limit(1);
    return {
      isClosed: row.closedOn !== null,
      isAccrual: row.valuationMode === "accrual",
      hasOtherEntries: others.length > 0,
    };
  };

  return {
    /** Appends a payment or a loss to a claim. Returns its id. */
    async addEntry(
      position: ClaimPosition,
      entry: {
        readonly type: ClaimPayment["kind"] | "write_down";
        readonly date: IsoDate;
        readonly amount: Money;
      },
    ): Promise<string> {
      const [created] = await transaction
        .insert(activities)
        .values({
          tenantId,
          ...position,
          type: entry.type,
          activityDate: entry.date,
          amount: entry.amount.amount.toFixed(),
          currency: entry.amount.currency,
          createdBy,
        })
        .returning({ id: activities.id });
      if (created === undefined) throw new Error("Activity insert returned no row");
      return created.id;
    },

    /** Appends the reversal of an entry. */
    async reverseEntry(activityId: string, reversedOn: IsoDate): Promise<void> {
      const [entry] = await transaction
        .select()
        .from(activities)
        .where(and(eq(activities.tenantId, tenantId), eq(activities.id, activityId)))
        .limit(1);
      if (entry === undefined) throw new Error("Activity not found in this household");
      await transaction.insert(activities).values(toReversal(entry, reversedOn, createdBy));
    },

    /** Sets what a claim is worth now, never before its latest balance. */
    async setClaimBalance(positionId: string, balance: Money, asOf: IsoDate): Promise<void> {
      const latest = await findLatestSnapshot(positionId);
      const date = latest !== undefined && latest.asOfDate > asOf ? latest.asOfDate : asOf;
      await saveBalance(positionId, date, balance);
    },

    /**
     * Adds a payment to the balance of the product it arrived in. A balance recorded after that day already
     * includes it, so it isn't touched.
     */
    async depositPayment(
      paymentId: string,
      target: ClaimPosition,
      payment: { readonly date: IsoDate; readonly amount: Money },
      options: { readonly isValuedFromTerms: boolean } = { isValuedFromTerms: false },
    ): Promise<void> {
      const latest = await findLatestSnapshot(target.positionId);
      const isIncluded =
        options.isValuedFromTerms || (latest !== undefined && latest.asOfDate > payment.date);
      await transaction.insert(activities).values({
        tenantId,
        ...target,
        type: "deposit",
        activityDate: payment.date,
        amount: payment.amount.amount.toFixed(),
        currency: payment.amount.currency,
        idempotencyKey: toDepositKey(paymentId),
        note: isIncluded ? null : BALANCE_UPDATED,
        createdBy,
      });
      if (isIncluded) return;
      const previous = createMoney(latest?.principalAmount ?? "0", payment.amount.currency);
      await saveBalance(target.positionId, payment.date, addMoney(previous, payment.amount));
    },

    /** Opens a product at the acquirer for money that leaves a claim, in an account of the same person. */
    async openProduct(from: ClaimPosition, product: NewAcquirerProduct): Promise<ClaimPosition> {
      const { acquirerInstitutionId, accountName, openedOn, deposit, ...instrument } = product;
      const accountId = await openAcquirerAccount(transaction, tenantId, {
        sourceAccountId: from.accountId,
        acquirerInstitutionId,
        accountName,
      });
      const [created] = await transaction
        .insert(instruments)
        .values({
          tenantId,
          ...instrument,
          ...(deposit === undefined
            ? { valuationMode: "manual_price", terms: {} }
            : { valuationMode: "accrual", startDate: openedOn, ...deposit }),
        })
        .returning({ id: instruments.id });
      if (created === undefined) throw new Error("Instrument insert returned no row");
      const [position] = await transaction
        .insert(positions)
        .values({
          tenantId,
          accountId,
          instrumentId: created.id,
          openedOn,
          transferredFromPositionId: from.positionId,
        })
        .returning({ id: positions.id });
      if (position === undefined) throw new Error("Position insert returned no row");
      return { positionId: position.id, accountId };
    },

    /**
     * Whether a payment can be undone: not if it opened a product that was renewed, moved or closed since, or a
     * deposit with payments received.
     */
    async canUndoDeposit(paymentId: string): Promise<boolean> {
      const opened = await findOpenedProduct(paymentId);
      return opened === undefined || (!opened.isClosed && !(opened.isAccrual && opened.hasOtherEntries));
    },

    /**
     * Takes a payment back out of the product it arrived in: from the balances payments produced since that
     * day, up to the first one the household recorded itself.
     */
    async undoDeposit(paymentId: string, reversedOn: IsoDate): Promise<void> {
      const [deposit] = await transaction
        .select()
        .from(activities)
        .where(and(eq(activities.tenantId, tenantId), eq(activities.idempotencyKey, toDepositKey(paymentId))))
        .limit(1);
      if (deposit === undefined || deposit.positionId === null) return;
      const { positionId } = deposit;
      const opened = await findOpenedProduct(paymentId);
      if (deposit.note === BALANCE_UPDATED) {
        const updates = await transaction
          .select({ date: activities.activityDate })
          .from(activities)
          .where(
            and(
              eq(activities.tenantId, tenantId),
              eq(activities.positionId, positionId),
              eq(activities.note, BALANCE_UPDATED),
              isNull(activities.reversesActivityId),
              isNotReversed(),
            ),
          );
        const dates = new Set(updates.map(({ date }) => date));
        const snapshots = await transaction
          .select()
          .from(holdingsSnapshots)
          .where(
            and(
              eq(holdingsSnapshots.tenantId, tenantId),
              eq(holdingsSnapshots.positionId, positionId),
              gte(holdingsSnapshots.asOfDate, deposit.activityDate),
            ),
          )
          .orderBy(asc(holdingsSnapshots.asOfDate));
        for (const snapshot of snapshots) {
          if (!dates.has(snapshot.asOfDate)) break;
          if (snapshot.principalAmount === null) continue;
          await transaction
            .update(holdingsSnapshots)
            .set({
              principalAmount: Decimal.max(
                new Decimal(snapshot.principalAmount).minus(deposit.amount),
                0,
              ).toFixed(),
            })
            .where(and(eq(holdingsSnapshots.tenantId, tenantId), eq(holdingsSnapshots.id, snapshot.id)));
        }
      }
      await transaction.insert(activities).values(toReversal(deposit, reversedOn, createdBy));
      // The product it opened goes too, unless the household has something else in it.
      if (opened === undefined || opened.hasOtherEntries) return;
      const left = await findLatestSnapshot(positionId);
      if (
        left === undefined ||
        (left.principalAmount !== null && new Decimal(left.principalAmount).isZero())
      ) {
        await removeTransferredPosition(transaction, tenantId, { positionId, accountId: deposit.accountId });
      }
    },
  };
}

/** A product to open at the acquirer: a balance, or a deposit with terms. */
export type NewAcquirerProduct = {
  readonly acquirerInstitutionId: string;
  readonly accountName: string;
  readonly openedOn: IsoDate;
  readonly instrumentType: InstrumentType;
  readonly aliasKey: string | null;
  readonly aliasJurisdictionCode: string | null;
  readonly name: string;
  readonly currency: CurrencyCode;
  /** Stored terms (`schemaVersion: 1`), already validated; `undefined` for a balance. */
  readonly deposit: { readonly terms: Record<string, unknown>; readonly maturityDate: IsoDate } | undefined;
};

/** Marks a deposit that also raised its product's balance. */
const BALANCE_UPDATED = "balance_updated";

const isNotReversed = () =>
  sql`not exists (select 1 from ${activities} as reversal where reversal.reverses_activity_id = ${activities.id})`;

function toReversal(
  entry: typeof activities.$inferSelect,
  reversedOn: string,
  createdBy: string,
): typeof activities.$inferInsert {
  const { tenantId, accountId, positionId, type, amount, currency, id } = entry;
  return {
    tenantId,
    accountId,
    positionId,
    type,
    activityDate: reversedOn,
    amount,
    currency,
    reversesActivityId: id,
    createdBy,
  };
}

/** Settlements of failures (ADR-0028 §4), scoped to one household. */
export function createSettlementRepository(db: Database) {
  return {
    /** Settlements that count, by institution name. */
    async listSettlements(tenantId: TenantId): Promise<Settlement[]> {
      return loadSettlements(db, tenantId);
    },

    /**
     * Runs a change to a settlement's claims in one transaction, one at a time. `change` gets the settlement as
     * it is then, or `undefined` if it doesn't count.
     */
    async changeClaims<Outcome>(
      tenantId: TenantId,
      input: { readonly settlementId: string; readonly changedBy: string },
      change: (settlement: Settlement | undefined, ledger: ClaimLedger) => Promise<Outcome>,
    ): Promise<Outcome> {
      return db.transaction(async (transaction) => {
        await transaction
          .select({ id: resolutionSettlements.id })
          .from(resolutionSettlements)
          .where(
            and(
              eq(resolutionSettlements.tenantId, tenantId),
              eq(resolutionSettlements.id, input.settlementId),
            ),
          )
          .for("update");
        const [settlement] = await loadSettlements(transaction, tenantId, input.settlementId);
        return change(settlement, createClaimLedger(transaction, tenantId, input.changedBy));
      });
    },

    /**
     * The household's debts at the institution when it was settled: those it closed, and those it left as they
     * were. Balances are the latest recorded.
     */
    async listDebts(
      tenantId: TenantId,
      settlement: Pick<Settlement, "settlementId" | "institutionId">,
    ): Promise<
      { accountId: string; currency: string; principalAmount: string; overdueAmount: string | null }[]
    > {
      const rows = await db
        .selectDistinctOn([positions.id], {
          accountId: positions.accountId,
          currency: holdingsSnapshots.currency,
          principalAmount: holdingsSnapshots.principalAmount,
          overdueAmount: holdingsSnapshots.overdueAmount,
        })
        .from(positions)
        .innerJoin(instruments, eq(positions.instrumentId, instruments.id))
        .innerJoin(accounts, eq(positions.accountId, accounts.id))
        .innerJoin(holdingsSnapshots, eq(holdingsSnapshots.positionId, positions.id))
        .where(
          and(
            eq(positions.tenantId, tenantId),
            isNull(positions.deletedAt),
            isNull(positions.openedBySettlementId),
            eq(instruments.instrumentType, "liability"),
            sql`coalesce(${instruments.issuerInstitutionId}, ${accounts.institutionId}) = ${settlement.institutionId}`,
            or(isNull(positions.closedOn), eq(positions.closedBySettlementId, settlement.settlementId)),
          ),
        )
        .orderBy(positions.id, desc(holdingsSnapshots.asOfDate));
      return rows.flatMap(({ principalAmount, ...debt }) =>
        principalAmount === null ? [] : [{ ...debt, principalAmount }],
      );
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
                ne(activities.type, "write_down"),
                isNotReversed(),
              ),
            )
            .limit(1);
          if (payment !== undefined) return "settlement_has_payments";
          // An estimate goes with the claim it was about.
          const writeDowns = await transaction
            .select()
            .from(activities)
            .where(
              and(
                eq(activities.tenantId, tenantId),
                inArray(activities.positionId, openedIds),
                eq(activities.type, "write_down"),
                isNull(activities.reversesActivityId),
                isNotReversed(),
              ),
            );
          if (writeDowns.length > 0) {
            await transaction
              .insert(activities)
              .values(writeDowns.map((entry) => toReversal(entry, entry.activityDate, undoneBy)));
          }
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
