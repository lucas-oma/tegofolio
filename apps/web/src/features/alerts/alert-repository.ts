// SPDX-License-Identifier: AGPL-3.0-only
import {
  ALERT_RULES,
  createRate,
  DEFAULT_ALERT_THRESHOLDS,
  parseEntityId,
  type AlertRule,
  type AlertThresholds,
  type InstitutionStatusEvent,
  type IsoDate,
  type Rate,
  type TenantId,
} from "@tego/core";
import {
  alerts,
  alertSettings,
  expectedCashflows,
  householdMembers,
  institutions,
  institutionStatusEvents,
  instruments,
  positions,
  tenants,
  toInstitutionStatusEvent,
  type Database,
} from "@tego/db";
import { and, asc, count, desc, eq, inArray, isNotNull, isNull, lt, notInArray, or, sql } from "drizzle-orm";

import { alertDetailsSchema, type AlertDetails } from "./alert-schemas";

/** An alert as shown to its household. */
export type StoredAlert = {
  readonly id: string;
  readonly rule: AlertRule;
  readonly institutionName: string | null;
  readonly memberName: string | null;
  readonly positionId: string | null;
  readonly positionName: string | null;
  readonly details: AlertDetails;
  readonly openedOn: string;
  readonly resolvedOn: string | null;
  readonly isRead: boolean;
};

/** An alert to open, or to keep current. */
export type AlertDraft = {
  readonly rule: AlertRule;
  readonly dedupeKey: string;
  readonly institutionId: string | null;
  readonly householdMemberId: string | null;
  readonly positionId: string | null;
  readonly details: AlertDetails;
};

/** How long a household is told that an official status was withdrawn. */
const CORRECTION_NOTICE_DAYS = 30;

const toThreshold = (value: string | null): Rate | undefined =>
  value === null ? undefined : createRate(value);

/** Alert data access, scoped to one household. */
export function createAlertRepository(db: Database) {
  const isOpen = (tenantId: TenantId) => and(eq(alerts.tenantId, tenantId), isNull(alerts.resolvedOn));

  return {
    async findThresholds(tenantId: TenantId): Promise<AlertThresholds> {
      const [row] = await db
        .select()
        .from(alertSettings)
        .where(eq(alertSettings.tenantId, tenantId))
        .limit(1);
      return row === undefined
        ? DEFAULT_ALERT_THRESHOLDS
        : {
            concentration: toThreshold(row.concentrationThreshold),
            subordinated: toThreshold(row.subordinatedThreshold),
          };
    },

    async saveThresholds(tenantId: TenantId, thresholds: AlertThresholds): Promise<void> {
      const values = {
        concentrationThreshold: thresholds.concentration?.toString() ?? null,
        subordinatedThreshold: thresholds.subordinated?.toString() ?? null,
      };
      await db
        .insert(alertSettings)
        .values({ tenantId, ...values })
        .onConflictDoUpdate({ target: alertSettings.tenantId, set: values });
    },

    /** Status events that count for the household: official ones and its own, by institution, oldest first. */
    async listStatusEvents(
      tenantId: TenantId,
      institutionIds: readonly string[],
    ): Promise<{ institutionId: string; event: InstitutionStatusEvent }[]> {
      if (institutionIds.length === 0) return [];
      const rows = await db
        .select()
        .from(institutionStatusEvents)
        .where(
          and(
            inArray(institutionStatusEvents.institutionId, [...institutionIds]),
            or(isNull(institutionStatusEvents.tenantId), eq(institutionStatusEvents.tenantId, tenantId)),
            isNull(institutionStatusEvents.retractedAt),
          ),
        )
        .orderBy(asc(institutionStatusEvents.createdAt), asc(institutionStatusEvents.id));
      return rows.map((row) => ({ institutionId: row.institutionId, event: toInstitutionStatusEvent(row) }));
    },

    /**
     * Official statuses the household was alerted about that were withdrawn in the last
     * `CORRECTION_NOTICE_DAYS` days.
     */
    async listCorrectedStatuses(
      tenantId: TenantId,
      asOf: IsoDate,
    ): Promise<{ institutionId: string; event: InstitutionStatusEvent }[]> {
      const rows = await db
        .selectDistinctOn([institutionStatusEvents.id], { event: institutionStatusEvents })
        .from(institutionStatusEvents)
        .innerJoin(
          alerts,
          and(
            eq(alerts.tenantId, tenantId),
            eq(alerts.rule, "institution_status"),
            eq(alerts.institutionId, institutionStatusEvents.institutionId),
            sql`${alerts.dedupeKey} like '%/' || ${institutionStatusEvents.id}::text`,
          ),
        )
        .where(
          and(
            isNull(institutionStatusEvents.tenantId),
            sql`${institutionStatusEvents.retractedAt} >= ${asOf}::date - ${CORRECTION_NOTICE_DAYS}::int`,
          ),
        );
      return rows.map(({ event }) => ({
        institutionId: event.institutionId,
        event: toInstitutionStatusEvent(event),
      }));
    },

    async listMissedPayments(
      tenantId: TenantId,
    ): Promise<
      { cashflowId: string; positionId: string; dueDate: string; amount: string; currency: string }[]
    > {
      return db
        .select({
          cashflowId: expectedCashflows.id,
          positionId: expectedCashflows.positionId,
          dueDate: expectedCashflows.dueDate,
          amount: expectedCashflows.amount,
          currency: expectedCashflows.currency,
        })
        .from(expectedCashflows)
        .innerJoin(positions, eq(expectedCashflows.positionId, positions.id))
        .where(
          and(
            eq(expectedCashflows.tenantId, tenantId),
            eq(expectedCashflows.status, "missed"),
            isNull(positions.deletedAt),
          ),
        );
    },

    /**
     * Makes the open alerts match what the rules found: opens new ones, updates the figures of those still
     * true, and resolves the rest, except for rules that couldn't be checked. Safe to run twice at once.
     */
    async syncAlerts(
      tenantId: TenantId,
      drafts: readonly AlertDraft[],
      options: { readonly uncheckedRules: readonly AlertRule[]; readonly asOf: IsoDate },
    ): Promise<void> {
      await db.transaction(async (transaction) => {
        for (const draft of drafts) {
          await transaction
            .insert(alerts)
            .values({ tenantId, openedOn: options.asOf, ...draft })
            .onConflictDoUpdate({
              target: [alerts.tenantId, alerts.dedupeKey],
              targetWhere: isNull(alerts.resolvedOn),
              set: { details: sql`excluded.details`, updatedAt: sql`now()` },
              setWhere: sql`${alerts.details} is distinct from excluded.details`,
            });
        }
        const found = drafts.map(({ dedupeKey }) => dedupeKey);
        await transaction
          .update(alerts)
          .set({ resolvedOn: sql`greatest(${alerts.openedOn}, ${options.asOf}::date)` })
          .where(
            and(
              isOpen(tenantId),
              found.length === 0 ? undefined : notInArray(alerts.dedupeKey, found),
              options.uncheckedRules.length === 0
                ? undefined
                : notInArray(alerts.rule, [...options.uncheckedRules]),
            ),
          );
      });
    },

    /** Open alerts (unread first, newest first), or the last ones resolved. */
    async listAlerts(
      tenantId: TenantId,
      options: { readonly isResolved: boolean; readonly limit: number },
    ): Promise<StoredAlert[]> {
      const rows = await db
        .select({
          alert: alerts,
          institutionName: institutions.name,
          memberName: householdMembers.displayName,
          positionName: instruments.name,
        })
        .from(alerts)
        .leftJoin(institutions, eq(alerts.institutionId, institutions.id))
        .leftJoin(householdMembers, eq(alerts.householdMemberId, householdMembers.id))
        .leftJoin(positions, eq(alerts.positionId, positions.id))
        .leftJoin(instruments, eq(positions.instrumentId, instruments.id))
        .where(
          options.isResolved
            ? and(eq(alerts.tenantId, tenantId), isNotNull(alerts.resolvedOn))
            : isOpen(tenantId),
        )
        .orderBy(
          ...(options.isResolved ? [desc(alerts.resolvedOn)] : [sql`${alerts.readAt} is not null`]),
          desc(alerts.openedOn),
          desc(alerts.id),
        )
        .limit(options.limit);
      return rows.flatMap(({ alert, institutionName, memberName, positionName }) => {
        const rule = ALERT_RULES.find((candidate) => candidate === alert.rule);
        if (rule === undefined) return [];
        return [
          {
            id: alert.id,
            rule,
            institutionName,
            memberName,
            positionId: alert.positionId,
            positionName,
            details: alertDetailsSchema.parse(alert.details),
            openedOn: alert.openedOn,
            resolvedOn: alert.resolvedOn,
            isRead: alert.readAt !== null,
          },
        ];
      });
    },

    async countOpenAlerts(tenantId: TenantId): Promise<{ open: number; unread: number }> {
      const [row] = await db
        .select({
          open: count(),
          unread: sql<number>`(count(*) filter (where ${alerts.readAt} is null))::int`,
        })
        .from(alerts)
        .where(isOpen(tenantId));
      return row ?? { open: 0, unread: 0 };
    },

    async markAllRead(tenantId: TenantId): Promise<void> {
      await db
        .update(alerts)
        .set({ readAt: new Date() })
        .where(and(isOpen(tenantId), isNull(alerts.readAt)));
    },
  };
}

export type AlertRepository = ReturnType<typeof createAlertRepository>;

/**
 * Cross-household queries for the daily exposure job only. Services never use these for a request; each
 * household is then processed with its own `tenantId`.
 */
export function createAlertJobRepository(db: Database) {
  return {
    async listHouseholdsDue(asOf: IsoDate, limit: number): Promise<TenantId[]> {
      const rows = await db
        .select({ tenantId: tenants.id })
        .from(tenants)
        .leftJoin(alertSettings, eq(alertSettings.tenantId, tenants.id))
        .where(or(isNull(alertSettings.evaluatedOn), lt(alertSettings.evaluatedOn, asOf)))
        .orderBy(asc(tenants.id))
        .limit(limit);
      return rows.map(({ tenantId }) => {
        const parsed = parseEntityId("tenant", tenantId);
        if (!parsed.ok) throw new Error(`Stored tenant id ${tenantId} is invalid`);
        return parsed.value;
      });
    },

    async markEvaluated(tenantId: TenantId, asOf: IsoDate): Promise<void> {
      await db
        .insert(alertSettings)
        .values({ tenantId, evaluatedOn: asOf })
        .onConflictDoUpdate({ target: alertSettings.tenantId, set: { evaluatedOn: asOf } });
    },
  };
}
