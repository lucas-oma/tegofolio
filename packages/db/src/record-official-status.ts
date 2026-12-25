// SPDX-License-Identifier: AGPL-3.0-only
import {
  findEffectiveStatusEvent,
  INSTITUTION_STATUSES,
  parseIsoDate,
  type InstitutionStatus,
  type InstitutionStatusEvent,
  type IsoDate,
} from "@tego/core";
import { and, asc, eq, isNull } from "drizzle-orm";

import { type Database } from "./database";
import { recordResolutionDetails, type ResolutionDetails } from "./record-resolution-details";
import { institutions, institutionStatusEvents } from "./schema";

type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

/** An official change of an institution's status, for every household of this instance (ADR-0016 rule 2). */
export type OfficialStatusInput = {
  readonly jurisdictionCode: string;
  readonly packKey: string;
  readonly status: InstitutionStatus;
  readonly effectiveDate: IsoDate;
  /** Where it was announced. Required: every official status must be traceable. */
  readonly sourceUrl: string;
  readonly note?: string;
  /** For a failure (`in_resolution`): the acquirer's pack id and the authority's exchange rates. */
  readonly acquirerPackKey?: string;
  readonly exchangeRates?: ResolutionDetails["exchangeRates"];
  /** Today's date, to work out the status in effect now. */
  readonly asOf: IsoDate;
};

export type RecordOfficialStatusResult =
  | { readonly outcome: "recorded" | "already_recorded"; readonly eventId: string }
  | { readonly outcome: "institution_not_found" | "acquirer_not_found" };

/** Records an official status. Recording the same status and date twice changes nothing. */
export async function recordOfficialStatus(
  db: Database,
  input: OfficialStatusInput,
): Promise<RecordOfficialStatusResult> {
  return db.transaction(async (transaction) => {
    const [institution] = await transaction
      .select({ id: institutions.id })
      .from(institutions)
      .where(
        and(
          eq(institutions.jurisdictionCode, input.jurisdictionCode),
          eq(institutions.packKey, input.packKey),
        ),
      )
      .for("update")
      .limit(1);
    if (institution === undefined) return { outcome: "institution_not_found" };
    const [existing] = await transaction
      .select({ id: institutionStatusEvents.id })
      .from(institutionStatusEvents)
      .where(
        and(
          eq(institutionStatusEvents.institutionId, institution.id),
          isNull(institutionStatusEvents.tenantId),
          isNull(institutionStatusEvents.retractedAt),
          eq(institutionStatusEvents.status, input.status),
          eq(institutionStatusEvents.effectiveDate, input.effectiveDate),
        ),
      )
      .limit(1);
    if (existing !== undefined) return { outcome: "already_recorded", eventId: existing.id };
    let acquirerInstitutionId: string | undefined;
    if (input.acquirerPackKey !== undefined) {
      const [acquirer] = await transaction
        .select({ id: institutions.id })
        .from(institutions)
        .where(
          and(
            eq(institutions.jurisdictionCode, input.jurisdictionCode),
            eq(institutions.packKey, input.acquirerPackKey),
          ),
        )
        .limit(1);
      if (acquirer === undefined || acquirer.id === institution.id) return { outcome: "acquirer_not_found" };
      acquirerInstitutionId = acquirer.id;
    }
    const [event] = await transaction
      .insert(institutionStatusEvents)
      .values({
        institutionId: institution.id,
        tenantId: null,
        status: input.status,
        effectiveDate: input.effectiveDate,
        source: { url: input.sourceUrl, ...(input.note === undefined ? {} : { note: input.note }) },
      })
      .returning({ id: institutionStatusEvents.id });
    if (event === undefined) throw new Error("Status event insert returned no row");
    if (input.status === "in_resolution") {
      await recordResolutionDetails(transaction, {
        tenantId: null,
        statusEventId: event.id,
        details: { acquirerInstitutionId, exchangeRates: input.exchangeRates },
      });
    }
    await refreshOfficialStatus(transaction, institution.id, input.asOf);
    return { outcome: "recorded", eventId: event.id };
  });
}

/** Undoes a mistaken official status. The event stays in the history but no longer counts. */
export async function retractOfficialStatus(
  db: Database,
  input: { readonly eventId: string; readonly asOf: IsoDate },
): Promise<"retracted" | "not_found"> {
  return db.transaction(async (transaction) => {
    const [event] = await transaction
      .update(institutionStatusEvents)
      .set({ retractedAt: new Date() })
      .where(
        and(
          eq(institutionStatusEvents.id, input.eventId),
          isNull(institutionStatusEvents.tenantId),
          isNull(institutionStatusEvents.retractedAt),
        ),
      )
      .returning({ institutionId: institutionStatusEvents.institutionId });
    if (event === undefined) return "not_found";
    await refreshOfficialStatus(transaction, event.institutionId, input.asOf);
    return "retracted";
  });
}

/** Updates `institutions.status`, which caches the latest official status. */
async function refreshOfficialStatus(
  transaction: Transaction,
  institutionId: string,
  asOf: IsoDate,
): Promise<void> {
  const rows = await transaction
    .select()
    .from(institutionStatusEvents)
    .where(
      and(
        eq(institutionStatusEvents.institutionId, institutionId),
        isNull(institutionStatusEvents.tenantId),
        isNull(institutionStatusEvents.retractedAt),
      ),
    )
    .orderBy(asc(institutionStatusEvents.createdAt), asc(institutionStatusEvents.id));
  const status = findEffectiveStatusEvent(rows.map(toInstitutionStatusEvent), asOf)?.status ?? "active";
  await transaction.update(institutions).set({ status }).where(eq(institutions.id, institutionId));
}

/** A stored status event in the form core works with. The table's CHECK guarantees a known status. */
export function toInstitutionStatusEvent(
  row: typeof institutionStatusEvents.$inferSelect,
): InstitutionStatusEvent {
  const status = INSTITUTION_STATUSES.find((candidate) => candidate === row.status);
  const effectiveDate = parseIsoDate(row.effectiveDate);
  if (status === undefined || !effectiveDate.ok) throw new Error(`Invalid status event ${row.id}`);
  return { eventId: row.id, status, effectiveDate: effectiveDate.value, isOfficial: row.tenantId === null };
}
