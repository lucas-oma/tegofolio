// SPDX-License-Identifier: AGPL-3.0-only
import { NextResponse } from "next/server";

import { getServerEnv } from "../../../../env";
import { buildOpenApiDocument } from "../../../../server/api/openapi-document";

export const dynamic = "force-dynamic";

/** `GET /api/v1/openapi.json`: the API description, generated from the route schemas. */
export function GET(): NextResponse {
  return NextResponse.json(buildOpenApiDocument({ serverUrl: getServerEnv().APP_URL }));
}
