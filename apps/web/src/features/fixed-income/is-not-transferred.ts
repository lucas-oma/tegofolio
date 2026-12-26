// SPDX-License-Identifier: AGPL-3.0-only
import { positions } from "@tego/db";
import { sql, type SQL } from "drizzle-orm";

/** Leaves out positions that moved to an acquirer: another one goes on with their money and payments. */
export const isNotTransferred = (): SQL =>
  sql`not exists (select 1 from ${positions} as transferred where transferred.transferred_from_position_id = ${positions.id} and transferred.deleted_at is null)`;
