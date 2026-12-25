// SPDX-License-Identifier: AGPL-3.0-only
import {
  createExchangeRate,
  findEffectiveResolution,
  isInstrumentType,
  isIssuerObligation,
  parseCurrencyCode,
  type ExchangeRate,
  type InstitutionStatus,
  type InstitutionStatusEvent,
  type IsoDate,
  type TenantId,
} from "@tego/core";
import {
  accounts,
  institutions,
  institutionStatusEvents,
  instruments,
  positions,
  recordResolutionDetails,
  resolutionEvents,
  resolutionExchangeRates,
  toInstitutionStatusEvent,
  type Database,
  type ResolutionDetails,
} from "@tego/db";
import { and, asc, eq, inArray, isNull, or, sql } from "drizzle-orm";

/** A failure in force for the household (ADR-0028 §2). */
export type InstitutionResolution = {
  readonly eventId: string;
  readonly institutionId: string;
  readonly resolutionDate: IsoDate;
  readonly isOfficial: boolean;
  readonly acquirerInstitutionId: string | undefined;
  /** Set by the authority for the payouts; empty when none are known. */
  readonly exchangeRates: readonly ExchangeRate[];
};

/** A status the household marked, or an official one, still counting. */
export type InstitutionStatusRecord = InstitutionStatusEvent & { readonly institutionId: string };

/** Institution statuses and failures, as one household sees them. */
export function createResolutionRepository(db: Database) {
  const listStatusRecords = async (
    tenantId: TenantId,
    institutionId?: string,
  ): Promise<InstitutionStatusRecord[]> => {
    const rows = await db
      .select()
      .from(institutionStatusEvents)
      .where(
        and(
          institutionId === undefined ? undefined : eq(institutionStatusEvents.institutionId, institutionId),
          or(isNull(institutionStatusEvents.tenantId), eq(institutionStatusEvents.tenantId, tenantId)),
          isNull(institutionStatusEvents.retractedAt),
        ),
      )
      .orderBy(asc(institutionStatusEvents.createdAt), asc(institutionStatusEvents.id));
    return rows.map((row) => ({ ...toInstitutionStatusEvent(row), institutionId: row.institutionId }));
  };

  const listResolutions = async (tenantId: TenantId, asOf: IsoDate): Promise<InstitutionResolution[]> => {
    const records = await listStatusRecords(tenantId);
    const effective = [...new Set(records.map(({ institutionId }) => institutionId))].flatMap(
      (institutionId) => {
        const event = findEffectiveResolution(
          records.filter((record) => record.institutionId === institutionId),
          asOf,
        );
        return event === undefined ? [] : [{ institutionId, event }];
      },
    );
    if (effective.length === 0) return [];
    const visible = or(isNull(resolutionEvents.tenantId), eq(resolutionEvents.tenantId, tenantId));
    const rows = await db
      .select({ resolution: resolutionEvents, rate: resolutionExchangeRates })
      .from(resolutionEvents)
      .leftJoin(resolutionExchangeRates, eq(resolutionExchangeRates.resolutionEventId, resolutionEvents.id))
      .where(
        and(
          visible,
          inArray(
            resolutionEvents.statusEventId,
            effective.map(({ event }) => event.eventId),
          ),
        ),
      );
    return effective.map(({ institutionId, event }) => {
      const own = rows.filter(({ resolution }) => resolution.statusEventId === event.eventId);
      return {
        eventId: event.eventId,
        institutionId,
        resolutionDate: event.effectiveDate,
        isOfficial: event.isOfficial,
        acquirerInstitutionId: own[0]?.resolution.acquirerInstitutionId ?? undefined,
        exchangeRates: own.flatMap(({ rate }) => {
          const base = parseCurrencyCode(rate?.base ?? "");
          const quote = parseCurrencyCode(rate?.quote ?? "");
          return rate !== null && base.ok && quote.ok
            ? [createExchangeRate(base.value, quote.value, rate.rate)]
            : [];
        }),
      };
    });
  };

  return {
    listStatusRecords,

    /** The failure in force on `asOf` at each institution that has one. */
    listResolutions,

    /**
     * The household's open positions, and debts, whose issuer (or, without one, whose account's institution)
     * failed by `asOf`. Their value stops on the resolution date (ADR-0028 §3).
     */
    async listFrozenPositions(tenantId: TenantId, asOf: IsoDate): Promise<FrozenPositions> {
      const resolutions = new Map(
        (await listResolutions(tenantId, asOf)).map((entry) => [entry.institutionId, entry]),
      );
      if (resolutions.size === 0) return new Map();
      const issuerId = sql<string>`coalesce(${instruments.issuerInstitutionId}, ${accounts.institutionId})`;
      const rows = await db
        .select({ positionId: positions.id, type: instruments.instrumentType, issuerId })
        .from(positions)
        .innerJoin(instruments, eq(positions.instrumentId, instruments.id))
        .innerJoin(accounts, eq(positions.accountId, accounts.id))
        .where(
          and(
            eq(positions.tenantId, tenantId),
            isNull(positions.deletedAt),
            isNull(positions.closedOn),
            inArray(issuerId, [...resolutions.keys()]),
          ),
        );
      return new Map(
        rows.flatMap(({ positionId, type, issuerId: id }) => {
          const resolution = resolutions.get(id);
          const isFrozen = type === "liability" || (isInstrumentType(type) && isIssuerObligation(type));
          return resolution !== undefined && isFrozen ? [[positionId, resolution] as const] : [];
        }),
      );
    },

    /** Marks a status for the household only. `undefined` if it already marked the same one that day. */
    async recordOwnStatus(
      tenantId: TenantId,
      input: {
        readonly institutionId: string;
        readonly status: InstitutionStatus;
        readonly effectiveDate: IsoDate;
        readonly note: string | undefined;
        readonly recordedBy: string;
        readonly details: ResolutionDetails;
      },
    ): Promise<string | undefined> {
      const { institutionId, status, effectiveDate, note, recordedBy, details } = input;
      return db.transaction(async (transaction) => {
        // Locks the institution, so sending the same form twice can't record it twice.
        await transaction
          .select({ id: institutions.id })
          .from(institutions)
          .where(eq(institutions.id, institutionId))
          .for("update");
        const [existing] = await transaction
          .select({ id: institutionStatusEvents.id })
          .from(institutionStatusEvents)
          .where(
            and(
              eq(institutionStatusEvents.tenantId, tenantId),
              eq(institutionStatusEvents.institutionId, institutionId),
              eq(institutionStatusEvents.status, status),
              eq(institutionStatusEvents.effectiveDate, effectiveDate),
              isNull(institutionStatusEvents.retractedAt),
            ),
          )
          .limit(1);
        if (existing !== undefined) return undefined;
        const [event] = await transaction
          .insert(institutionStatusEvents)
          .values({
            tenantId,
            institutionId,
            status,
            effectiveDate,
            recordedBy,
            source: note === undefined ? {} : { note },
          })
          .returning({ id: institutionStatusEvents.id });
        if (event === undefined) throw new Error("Status event insert returned no row");
        if (status === "in_resolution") {
          await recordResolutionDetails(transaction, { tenantId, statusEventId: event.id, details });
        }
        return event.id;
      });
    },

    /** Undoes one of the household's own markings; it stays in the history. `false` if it isn't one. */
    async retractOwnStatus(tenantId: TenantId, eventId: string, retractedBy: string): Promise<boolean> {
      const rows = await db
        .update(institutionStatusEvents)
        .set({ retractedAt: new Date(), retractedBy })
        .where(
          and(
            eq(institutionStatusEvents.tenantId, tenantId),
            eq(institutionStatusEvents.id, eventId),
            isNull(institutionStatusEvents.retractedAt),
          ),
        )
        .returning({ id: institutionStatusEvents.id });
      return rows.length > 0;
    },
  };
}

/** Positions whose issuer failed, by id. */
export type FrozenPositions = ReadonlyMap<string, InstitutionResolution>;

/** Whether a payment falls after its issuer's failure: it's paused, never late (ADR-0028 §3). */
export function isPaymentPaused(
  frozen: FrozenPositions,
  payment: { readonly positionId: string; readonly dueDate: string },
): boolean {
  const resolution = frozen.get(payment.positionId);
  return resolution !== undefined && payment.dueDate > resolution.resolutionDate;
}

export type ResolutionRepository = ReturnType<typeof createResolutionRepository>;
