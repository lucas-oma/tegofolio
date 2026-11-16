// SPDX-License-Identifier: AGPL-3.0-only
import { sql } from "drizzle-orm";
import { NextResponse } from "next/server";

import { getDatabase } from "../../../server/database";

export const dynamic = "force-dynamic";

/** Liveness and database connectivity, for Docker health checks and uptime monitors. */
export async function GET(): Promise<NextResponse> {
  try {
    await getDatabase().execute(sql`select 1`);
    return NextResponse.json({ status: "ok", database: "ok" });
  } catch {
    return NextResponse.json({ status: "error", database: "unreachable" }, { status: 503 });
  }
}
