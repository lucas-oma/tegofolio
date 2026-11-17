// SPDX-License-Identifier: AGPL-3.0-only
import { type JurisdictionPack } from "@tego/jurisdictions-loader";
import { sql } from "drizzle-orm";

import { type Database } from "./database";
import {
  institutions,
  insuranceSchemeOverrides,
  insuranceSchemes,
  insuranceSchemeVersions,
  jurisdictions,
  parameterValues,
} from "./schema";
import { seedHolidayCalendars } from "./seed-holiday-calendars";
import { calculateJsonHash, toJsonValue } from "./to-json-value";

/** Counts of reference rows written by {@link seedReferenceData}. */
export type SeedReferenceDataSummary = {
  readonly jurisdictionCount: number;
  readonly institutionCount: number;
  readonly schemeCount: number;
  readonly schemeVersionCount: number;
  readonly schemeOverrideCount: number;
  readonly parameterValueCount: number;
  readonly holidayCount: number;
  readonly removedHolidayCount: number;
};

/**
 * Copies validated packs into the reference tables, in one transaction. It's idempotent: rows are
 * upserted by their natural keys, so running it again changes nothing unless a pack changed.
 *
 * Rows that disappear from a pack are kept, not deleted, because past coverage results may point at them.
 */
export async function seedReferenceData(
  db: Database,
  packs: readonly JurisdictionPack[],
): Promise<SeedReferenceDataSummary> {
  const summary = {
    jurisdictionCount: 0,
    institutionCount: 0,
    schemeCount: 0,
    schemeVersionCount: 0,
    schemeOverrideCount: 0,
    parameterValueCount: 0,
    holidayCount: 0,
    removedHolidayCount: 0,
  };

  await db.transaction(async (transaction) => {
    for (const pack of packs) {
      const { manifest } = pack;
      await transaction
        .insert(jurisdictions)
        .values({
          code: manifest.code,
          currency: manifest.currency,
          defaultLocale: manifest.defaultLocale,
          packVersion: manifest.version,
          status: manifest.status,
        })
        .onConflictDoUpdate({
          target: jurisdictions.code,
          set: {
            currency: sql`excluded.currency`,
            defaultLocale: sql`excluded.default_locale`,
            packVersion: sql`excluded.pack_version`,
            status: sql`excluded.status`,
          },
        });
      summary.jurisdictionCount += 1;

      const calendarCounts = await seedHolidayCalendars(transaction, pack);
      summary.holidayCount += calendarCounts.holidayCount;
      summary.removedHolidayCount += calendarCounts.removedHolidayCount;

      // Official institutions are shared rows (origin = 'pack', no tenant), keyed by their pack id.
      for (const institution of pack.institutions) {
        await transaction
          .insert(institutions)
          .values({
            origin: "pack",
            tenantId: null,
            jurisdictionCode: manifest.code,
            packKey: institution.id,
            name: institution.name,
            type: institution.type,
            regulator: institution.regulator ?? null,
            groupKey: institution.groupId ?? null,
          })
          .onConflictDoUpdate({
            target: [institutions.jurisdictionCode, institutions.packKey],
            set: {
              name: sql`excluded.name`,
              type: sql`excluded.type`,
              regulator: sql`excluded.regulator`,
              groupKey: sql`excluded.group_key`,
            },
          });
        summary.institutionCount += 1;
      }

      for (const series of pack.parameterSeries) {
        for (const value of series.values) {
          await transaction
            .insert(parameterValues)
            .values({
              seriesId: series.id,
              jurisdictionCode: manifest.code,
              effectiveFrom: value.effectiveFrom,
              effectiveTo: value.effectiveTo ?? null,
              amount: value.amount.amount.toString(),
              currency: value.amount.currency,
              source: toJsonValue(value.source),
            })
            .onConflictDoUpdate({
              target: [parameterValues.seriesId, parameterValues.effectiveFrom],
              set: {
                effectiveTo: sql`excluded.effective_to`,
                amount: sql`excluded.amount`,
                currency: sql`excluded.currency`,
                source: sql`excluded.source`,
              },
            });
          summary.parameterValueCount += 1;
        }
      }

      for (const scheme of pack.schemes) {
        await transaction
          .insert(insuranceSchemes)
          .values({
            id: scheme.id,
            jurisdictionCode: scheme.jurisdiction,
            name: scheme.name,
            law: scheme.law,
            administrator: scheme.administrator,
            source: toJsonValue(scheme.source),
          })
          .onConflictDoUpdate({
            target: insuranceSchemes.id,
            set: {
              name: sql`excluded.name`,
              law: sql`excluded.law`,
              administrator: sql`excluded.administrator`,
              source: sql`excluded.source`,
            },
          });
        summary.schemeCount += 1;

        for (const version of scheme.versions) {
          const { effectiveFrom, effectiveTo, ...rules } = version;
          await transaction
            .insert(insuranceSchemeVersions)
            .values({
              schemeId: scheme.id,
              effectiveFrom,
              effectiveTo: effectiveTo ?? null,
              rules: toJsonValue(rules),
              rulesHash: calculateJsonHash(rules),
              packVersion: manifest.version,
            })
            .onConflictDoUpdate({
              target: [insuranceSchemeVersions.schemeId, insuranceSchemeVersions.effectiveFrom],
              set: {
                effectiveTo: sql`excluded.effective_to`,
                rules: sql`excluded.rules`,
                rulesHash: sql`excluded.rules_hash`,
                packVersion: sql`excluded.pack_version`,
              },
            });
          summary.schemeVersionCount += 1;
        }

        for (const override of scheme.overrides) {
          const { id, type, effectiveFrom, effectiveTo, ...rules } = override;
          await transaction
            .insert(insuranceSchemeOverrides)
            .values({
              schemeId: scheme.id,
              overrideKey: id,
              type,
              effectiveFrom,
              effectiveTo: effectiveTo ?? null,
              rules: toJsonValue(rules),
              rulesHash: calculateJsonHash(rules),
            })
            .onConflictDoUpdate({
              target: [insuranceSchemeOverrides.schemeId, insuranceSchemeOverrides.overrideKey],
              set: {
                type: sql`excluded.type`,
                effectiveFrom: sql`excluded.effective_from`,
                effectiveTo: sql`excluded.effective_to`,
                rules: sql`excluded.rules`,
                rulesHash: sql`excluded.rules_hash`,
              },
            });
          summary.schemeOverrideCount += 1;
        }
      }
    }
  });

  return summary;
}
