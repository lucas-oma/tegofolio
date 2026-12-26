// SPDX-License-Identifier: AGPL-3.0-only
import {
  calculateUnitHolding,
  Decimal,
  findPriceOn,
  parseIsoDate,
  type CurrencyCode,
  type InstrumentType,
  type IsoDate,
  type TenantId,
} from "@tego/core";
import { accounts, holdingsSnapshots, instruments, positions, type Database } from "@tego/db";
import { and, desc, eq, isNotNull, isNull, lte, min, ne, or, sql } from "drizzle-orm";

import { isOpenOn } from "../../server/is-open-on";
import { END_OF_TIME, isUnitEntry, loadUnitHistories, type UnitHistory } from "../investments/unit-history";

/** A position with its most recent balance snapshot (balances-only tracking). */
export type PositionWithBalance = {
  readonly positionId: string;
  readonly accountId: string;
  readonly depositPurpose: string | null;
  /** Bought from another holder instead of opened at the issuer. */
  readonly isSecondaryMarketAcquisition: boolean;
  readonly instrument: {
    readonly name: string;
    readonly instrumentType: string;
    readonly aliasKey: string | null;
    readonly aliasJurisdictionCode: string | null;
    readonly currency: string;
    readonly maturityDate: string | null;
    /** `accrual`: valued from its terms; otherwise from its latest snapshot (ADR-0009). */
    readonly valuationMode: string;
    readonly terms: unknown;
    /** Who owes the money, when it isn't the account's institution. */
    readonly issuerInstitutionId: string | null;
    /** The country it's counted under, chosen by the person. */
    readonly countryCode: string | null;
  };
  readonly latest: {
    readonly asOfDate: string;
    readonly principalAmount: string;
    readonly accruedInterestAmount: string | null;
    /** For a debt: the part past due. */
    readonly overdueAmount: string | null;
  } | null;
};

/** New balance: a product at an account, with its value on a date. */
export type NewBalanceInput = {
  readonly accountId: string;
  readonly instrumentType: InstrumentType;
  readonly alias: { readonly key: string; readonly jurisdictionCode: string } | null;
  readonly name: string;
  /** `null` when the account's institution owes it. */
  readonly issuerInstitutionId: string | null;
  readonly currency: CurrencyCode;
  readonly asOfDate: IsoDate;
  /** Decimal strings, never floats. */
  readonly principalAmount: string;
  readonly accruedInterestAmount: string | null;
  /** For a debt: the part past due. */
  readonly overdueAmount: string | null;
  readonly maturityDate: IsoDate | null;
  /** Nominal annual rate as a fraction ("0.095"), if known. */
  readonly annualRate: string | null;
};

type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

/** Creates the instrument, the position and its first snapshot, inside the caller's transaction. */
export async function insertBalance(
  transaction: Transaction,
  tenantId: TenantId,
  input: NewBalanceInput,
): Promise<string> {
  const [account] = await transaction
    .select({ id: accounts.id })
    .from(accounts)
    .where(and(eq(accounts.tenantId, tenantId), eq(accounts.id, input.accountId), isNull(accounts.deletedAt)))
    .limit(1);
  if (account === undefined) throw new Error("Account not found in this household");
  const [instrument] = await transaction
    .insert(instruments)
    .values({
      tenantId,
      instrumentType: input.instrumentType,
      aliasKey: input.alias?.key ?? null,
      aliasJurisdictionCode: input.alias?.jurisdictionCode ?? null,
      name: input.name,
      currency: input.currency,
      issuerInstitutionId: input.issuerInstitutionId,
      valuationMode: "manual_price",
      terms: input.annualRate === null ? {} : { nominalAnnualRate: input.annualRate },
      maturityDate: input.maturityDate,
    })
    .returning({ id: instruments.id });
  if (instrument === undefined) throw new Error("Instrument insert returned no row");
  const [position] = await transaction
    .insert(positions)
    .values({ tenantId, accountId: account.id, instrumentId: instrument.id, openedOn: input.asOfDate })
    .returning({ id: positions.id });
  if (position === undefined) throw new Error("Position insert returned no row");
  await transaction.insert(holdingsSnapshots).values({
    tenantId,
    positionId: position.id,
    asOfDate: input.asOfDate,
    principalAmount: input.principalAmount,
    accruedInterestAmount: input.accruedInterestAmount,
    overdueAmount: input.overdueAmount,
    currency: input.currency,
  });
  return position.id;
}

/** Units × latest price, as a balance on the price's date; `null` when there are units but no price. */
function toUnitsValue(
  history: UnitHistory | undefined,
  asOf: IsoDate = END_OF_TIME,
): PositionWithBalance["latest"] {
  if (history === undefined) return null;
  const { currency, opening } = history;
  const entries = history.entries.filter(({ date }) => date <= asOf);
  const holding = calculateUnitHolding({
    currency,
    opening,
    entries: entries.filter(isUnitEntry),
    asOf,
  });
  if (!holding.ok) return null;
  const { quantity } = holding.value;
  const price = findPriceOn(history.prices, asOf);
  const value = quantity.isZero() ? new Decimal(0) : price?.price.amount.times(quantity);
  const asOfDate = quantity.isZero() ? (entries.at(-1)?.date ?? opening?.date) : price?.date;
  return value === undefined || asOfDate === undefined
    ? null
    : { asOfDate, principalAmount: value.toFixed(), accruedInterestAmount: null, overdueAmount: null };
}

/** Balance data access, scoped to one household. */
export function createBalanceRepository(db: Database) {
  return {
    /** Creates the instrument, the position and its first snapshot in one transaction. */
    async addBalance(tenantId: TenantId, input: NewBalanceInput): Promise<string> {
      return db.transaction((transaction) => insertBalance(transaction, tenantId, input));
    },

    /** The first day the household had anything: when a product started, or its first balance. */
    async findFirstDay(tenantId: TenantId): Promise<IsoDate | undefined> {
      const [row] = await db
        .select({ opened: min(positions.openedOn), recorded: min(holdingsSnapshots.asOfDate) })
        .from(positions)
        .leftJoin(holdingsSnapshots, eq(holdingsSnapshots.positionId, positions.id))
        .where(and(eq(positions.tenantId, tenantId), isNull(positions.deletedAt)));
      const [first] = [row?.opened, row?.recorded].filter((date) => typeof date === "string").sort();
      const parsed = parseIsoDate(first ?? "");
      return parsed.ok ? parsed.value : undefined;
    },

    /** Records a new balance for an existing position; a second entry on the same date replaces the first. */
    async recordSnapshot(
      tenantId: TenantId,
      positionId: string,
      snapshot: {
        readonly asOfDate: IsoDate;
        readonly principalAmount: string;
        readonly accruedInterestAmount: string | null;
        readonly overdueAmount: string | null;
      },
    ): Promise<boolean> {
      const [position] = await db
        .select({ id: positions.id, currency: instruments.currency })
        .from(positions)
        .innerJoin(instruments, eq(positions.instrumentId, instruments.id))
        .where(
          and(
            eq(positions.tenantId, tenantId),
            eq(positions.id, positionId),
            isNull(positions.deletedAt),
            isNull(positions.closedOn),
            // A claim's balance comes from its settlement and the payments received.
            ne(instruments.instrumentType, "claim"),
            // Held in units: its value is units × price.
            ne(instruments.valuationMode, "market_price"),
          ),
        )
        .limit(1);
      if (position === undefined) return false;
      await db
        .insert(holdingsSnapshots)
        .values({ tenantId, positionId, currency: position.currency, ...snapshot })
        .onConflictDoUpdate({
          target: [holdingsSnapshots.positionId, holdingsSnapshots.asOfDate],
          set: {
            principalAmount: sql`excluded.principal_amount`,
            accruedInterestAmount: sql`excluded.accrued_interest_amount`,
            overdueAmount: sql`excluded.overdue_amount`,
          },
        });
      return true;
    },

    /**
     * Open positions of the household with their latest balance, or units × latest price. With `pastDate`,
     * those held at the end of that day, with what was known of them by then.
     */
    async listPositionsWithLatestBalance(
      tenantId: TenantId,
      pastDate?: IsoDate,
    ): Promise<PositionWithBalance[]> {
      const rows = await db
        .selectDistinctOn([positions.id], {
          position: positions,
          instrument: instruments,
          snapshot: holdingsSnapshots,
        })
        .from(positions)
        .innerJoin(instruments, eq(positions.instrumentId, instruments.id))
        .leftJoin(
          holdingsSnapshots,
          and(
            eq(holdingsSnapshots.positionId, positions.id),
            pastDate === undefined ? undefined : lte(holdingsSnapshots.asOfDate, pastDate),
          ),
        )
        .where(
          and(
            eq(positions.tenantId, tenantId),
            isNull(positions.deletedAt),
            isOpenOn(pastDate),
            // A balance can be dated before the day its product was added.
            pastDate === undefined
              ? undefined
              : or(lte(positions.openedOn, pastDate), isNotNull(holdingsSnapshots.id)),
          ),
        )
        // One row per position: its newest snapshot. The history isn't read.
        .orderBy(positions.id, desc(holdingsSnapshots.asOfDate));
      const histories = await loadUnitHistories(
        db,
        tenantId,
        rows
          .filter(({ instrument }) => instrument.valuationMode === "market_price")
          .map(({ position }) => position.id),
        pastDate,
      );
      return rows
        .sort((a, b) => a.position.createdAt.getTime() - b.position.createdAt.getTime())
        .map(({ position, instrument, snapshot }) => ({
          positionId: position.id,
          accountId: position.accountId,
          depositPurpose: position.depositPurpose,
          isSecondaryMarketAcquisition: position.isSecondaryMarketAcquisition,
          instrument: {
            name: instrument.name,
            instrumentType: instrument.instrumentType,
            aliasKey: instrument.aliasKey,
            aliasJurisdictionCode: instrument.aliasJurisdictionCode,
            currency: instrument.currency,
            maturityDate: instrument.maturityDate,
            valuationMode: instrument.valuationMode,
            terms: instrument.terms,
            issuerInstitutionId: instrument.issuerInstitutionId,
            countryCode: instrument.countryCode,
          },
          latest:
            instrument.valuationMode === "market_price"
              ? toUnitsValue(histories.get(position.id), pastDate)
              : snapshot === null || snapshot.principalAmount === null
                ? null
                : {
                    asOfDate: snapshot.asOfDate,
                    principalAmount: snapshot.principalAmount,
                    accruedInterestAmount: snapshot.accruedInterestAmount,
                    overdueAmount: snapshot.overdueAmount,
                  },
        }));
    },
  };
}

export type BalanceRepository = ReturnType<typeof createBalanceRepository>;
