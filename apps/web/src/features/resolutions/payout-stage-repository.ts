// SPDX-License-Identifier: AGPL-3.0-only
import {
  createMoney,
  parseCurrencyCode,
  parseIsoDate,
  PAYOUT_DEBT_TREATMENTS,
  type IsoDate,
  type Money,
  type PayoutStage,
  type TenantId,
} from "@tego/core";
import { institutionStatusEvents, resolutionEvents, resolutionPayoutStages, type Database } from "@tego/db";
import { and, asc, eq, isNull, or } from "drizzle-orm";
import { z } from "zod";

/** A payout stage as the household sees it. */
export type AnnouncedStage = PayoutStage & {
  readonly stageId: string;
  readonly payableOn: IsoDate;
  readonly isOfficial: boolean;
  /** Where it was announced, as typed. */
  readonly note: string | undefined;
};

const stageSourceSchema = z.object({ note: z.string().optional() });

/** Payout stages (ADR-0028 §5): official ones, and those the household added. */
export function createPayoutStageRepository(db: Database) {
  return {
    /** By date. Stages of any marking of the failure that still counts are included. */
    async listStages(tenantId: TenantId, institutionId: string): Promise<AnnouncedStage[]> {
      const rows = await db
        .select({ stage: resolutionPayoutStages })
        .from(resolutionPayoutStages)
        .innerJoin(resolutionEvents, eq(resolutionPayoutStages.resolutionEventId, resolutionEvents.id))
        .innerJoin(institutionStatusEvents, eq(resolutionEvents.statusEventId, institutionStatusEvents.id))
        .where(
          and(
            eq(institutionStatusEvents.institutionId, institutionId),
            isNull(institutionStatusEvents.retractedAt),
            or(isNull(institutionStatusEvents.tenantId), eq(institutionStatusEvents.tenantId, tenantId)),
            or(isNull(resolutionPayoutStages.tenantId), eq(resolutionPayoutStages.tenantId, tenantId)),
          ),
        )
        .orderBy(asc(resolutionPayoutStages.payableOn), asc(resolutionPayoutStages.createdAt));
      return rows.map(({ stage }) => {
        const currency = parseCurrencyCode(stage.currency);
        const payableOn = parseIsoDate(stage.payableOn);
        const debtTreatment = PAYOUT_DEBT_TREATMENTS.find((value) => value === stage.debtTreatment);
        const source = stageSourceSchema.safeParse(stage.source);
        if (!currency.ok || !payableOn.ok || debtTreatment === undefined) {
          throw new Error(`Payout stage ${stage.id} has invalid stored values`);
        }
        return {
          stageId: stage.id,
          payableOn: payableOn.value,
          isOfficial: stage.tenantId === null,
          cumulativeCeiling: createMoney(stage.cumulativeCeiling, currency.value),
          maximumBalance:
            stage.maximumBalance === null ? undefined : createMoney(stage.maximumBalance, currency.value),
          debtTreatment,
          note: source.success ? source.data.note : undefined,
        };
      });
    },

    /** Adds a stage for the household only, to the failure `statusEventId` marks. `false` if there's none. */
    async addOwnStage(
      tenantId: TenantId,
      statusEventId: string,
      stage: PayoutStage & { readonly payableOn: IsoDate; readonly note: string | undefined },
    ): Promise<boolean> {
      const [event] = await db
        .select({ id: resolutionEvents.id })
        .from(resolutionEvents)
        .where(
          and(
            eq(resolutionEvents.statusEventId, statusEventId),
            or(isNull(resolutionEvents.tenantId), eq(resolutionEvents.tenantId, tenantId)),
          ),
        )
        .limit(1);
      if (event === undefined) return false;
      const { cumulativeCeiling, maximumBalance, debtTreatment, payableOn, note } = stage;
      await db.insert(resolutionPayoutStages).values({
        tenantId,
        resolutionEventId: event.id,
        payableOn,
        cumulativeCeiling: toText(cumulativeCeiling),
        currency: cumulativeCeiling.currency,
        maximumBalance: maximumBalance === undefined ? null : toText(maximumBalance),
        debtTreatment,
        source: note === undefined ? {} : { note },
      });
      return true;
    },

    /** Removes one of the household's own stages. `false` if it isn't one. */
    async removeOwnStage(tenantId: TenantId, stageId: string): Promise<boolean> {
      const rows = await db
        .delete(resolutionPayoutStages)
        .where(and(eq(resolutionPayoutStages.tenantId, tenantId), eq(resolutionPayoutStages.id, stageId)))
        .returning({ id: resolutionPayoutStages.id });
      return rows.length > 0;
    },
  };
}

const toText = ({ amount }: Money): string => amount.toFixed();

export type PayoutStageRepository = ReturnType<typeof createPayoutStageRepository>;
