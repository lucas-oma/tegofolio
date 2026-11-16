// SPDX-License-Identifier: AGPL-3.0-only
import { jurisdictions, type Database } from "@tego/db";
import { asc, gt } from "drizzle-orm";

import { type Page, type PaginationQuery } from "../../server/api/pagination";
import { type Jurisdiction } from "./jurisdiction-schemas";

/** Reference data shared by every household (not tenant-scoped, ADR-0008). */
export function createJurisdictionRepository(db: Database) {
  return {
    /** Jurisdictions ordered by code; the cursor is the last code of the previous page. */
    async listJurisdictions(query: PaginationQuery): Promise<Page<Jurisdiction>> {
      const rows = await db
        .select()
        .from(jurisdictions)
        .where(query.cursor === undefined ? undefined : gt(jurisdictions.code, query.cursor))
        .orderBy(asc(jurisdictions.code))
        .limit(query.limit + 1);
      const page = rows.slice(0, query.limit).map((row) => ({
        code: row.code,
        currency: row.currency,
        defaultLocale: row.defaultLocale,
        packVersion: row.packVersion,
        status: toStatus(row.status),
      }));
      const last = page.at(-1);
      return { data: page, nextCursor: rows.length > query.limit && last !== undefined ? last.code : null };
    },
  };
}

function toStatus(status: string): Jurisdiction["status"] {
  return status === "stable" || status === "beta" ? status : "draft";
}
