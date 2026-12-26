// SPDX-License-Identifier: AGPL-3.0-only
import { type CurrencyCode, type InstrumentType, type IsoDate, type TenantId } from "@tego/core";
import { accounts, institutions, instruments, positions, type Database } from "@tego/db";
import { and, eq, isNull } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

/** A new fixed-rate instrument and the position that holds it. */
export type NewDeposit = {
  readonly accountId: string;
  readonly instrumentType: InstrumentType;
  readonly alias: { readonly key: string; readonly jurisdictionCode: string } | null;
  readonly name: string;
  /** `null` when the account's institution owes it. */
  readonly issuerInstitutionId: string | null;
  readonly currency: CurrencyCode;
  /** Stored terms (`schemaVersion: 1`), already validated. */
  readonly terms: Record<string, unknown>;
  readonly startDate: IsoDate;
  readonly maturityDate: IsoDate;
};

/** A deposit with what its page shows. */
export type DepositDetails = {
  readonly positionId: string;
  readonly accountId: string;
  readonly accountName: string;
  readonly institutionName: string | null;
  /** Who owes it, when it isn't the account's institution. */
  readonly issuerName: string | null;
  readonly instrument: {
    readonly name: string;
    readonly instrumentType: string;
    readonly aliasKey: string | null;
    readonly aliasJurisdictionCode: string | null;
    readonly currency: string;
    readonly terms: unknown;
  };
};

/** Fixed-rate deposit data access, scoped to one household. */
export function createDepositRepository(db: Database) {
  return {
    /** Creates the instrument and its position in one transaction; the account must be in the household. */
    async addDeposit(tenantId: TenantId, input: NewDeposit): Promise<string | undefined> {
      return db.transaction(async (transaction) => {
        const [account] = await transaction
          .select({ id: accounts.id })
          .from(accounts)
          .where(
            and(
              eq(accounts.tenantId, tenantId),
              eq(accounts.id, input.accountId),
              isNull(accounts.deletedAt),
            ),
          )
          .limit(1);
        if (account === undefined) return undefined;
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
            valuationMode: "accrual",
            terms: input.terms,
            startDate: input.startDate,
            maturityDate: input.maturityDate,
          })
          .returning({ id: instruments.id });
        if (instrument === undefined) throw new Error("Instrument insert returned no row");
        const [position] = await transaction
          .insert(positions)
          .values({ tenantId, accountId: account.id, instrumentId: instrument.id, openedOn: input.startDate })
          .returning({ id: positions.id });
        if (position === undefined) throw new Error("Position insert returned no row");
        return position.id;
      });
    },

    async findDeposit(tenantId: TenantId, positionId: string): Promise<DepositDetails | undefined> {
      const issuers = alias(institutions, "issuer");
      const [row] = await db
        .select({
          positionId: positions.id,
          accountId: accounts.id,
          accountName: accounts.name,
          institutionName: institutions.name,
          issuerName: issuers.name,
          name: instruments.name,
          instrumentType: instruments.instrumentType,
          aliasKey: instruments.aliasKey,
          aliasJurisdictionCode: instruments.aliasJurisdictionCode,
          currency: instruments.currency,
          terms: instruments.terms,
        })
        .from(positions)
        .innerJoin(instruments, eq(positions.instrumentId, instruments.id))
        .innerJoin(accounts, eq(positions.accountId, accounts.id))
        .leftJoin(institutions, eq(accounts.institutionId, institutions.id))
        .leftJoin(issuers, eq(instruments.issuerInstitutionId, issuers.id))
        .where(
          and(
            eq(positions.tenantId, tenantId),
            eq(positions.id, positionId),
            isNull(positions.deletedAt),
            eq(instruments.valuationMode, "accrual"),
          ),
        )
        .limit(1);
      if (row === undefined) return undefined;
      const { positionId: id, accountId, accountName, institutionName, issuerName, ...instrument } = row;
      return { positionId: id, accountId, accountName, institutionName, issuerName, instrument };
    },
  };
}

export type DepositRepository = ReturnType<typeof createDepositRepository>;
