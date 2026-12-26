// SPDX-License-Identifier: AGPL-3.0-only
import { NextResponse, type NextRequest } from "next/server";
import { hasLocale } from "next-intl";
import { v7 as uuidv7 } from "uuid";

import { getServerEnv } from "../../../../env";
import { createAccountRepository } from "../../../../features/accounts/account-repository";
import { createOwnerRepository } from "../../../../features/accounts/owner-repository";
import { createDataTransferRepository } from "../../../../features/data-transfer/data-transfer-repository";
import { buildExport, isExportFile } from "../../../../features/data-transfer/export-service";
import { createCalendarRepository } from "../../../../features/fixed-income/calendar-repository";
import { createCoverageRepository } from "../../../../features/insurance-coverage/coverage-repository";
import { createOwnCoverageRepository } from "../../../../features/own-coverage/own-coverage-repository";
import { createResolutionRepository } from "../../../../features/resolutions/resolution-repository";
import { routing } from "../../../../i18n/routing";
import { respondWithError } from "../../../../server/api/api-response";
import { getBusinessDate } from "../../../../server/business-date";
import { getDatabase } from "../../../../server/database";
import { getRequestTenantContext } from "../../../../server/request-tenant-context";

export const dynamic = "force-dynamic";

type ExportRouteContext = { readonly params: Promise<{ file: string }> };

/**
 * `GET /api/export/<file>?locale=es`: the signed-in household's data as a CSV
 * download (ADR-0025). Uses the session cookie; never cached.
 */
export async function GET(request: NextRequest, { params }: ExportRouteContext): Promise<NextResponse> {
  const requestId = uuidv7();
  const context = await getRequestTenantContext();
  if (!context.ok) return respondWithError(context.error, requestId);
  const { file } = await params;
  if (!isExportFile(file)) return respondWithError({ code: "not_found" }, requestId);
  const requestedLocale = request.nextUrl.searchParams.get("locale");
  const locale = hasLocale(routing.locales, requestedLocale) ? requestedLocale : routing.defaultLocale;

  const db = getDatabase();
  const { fileName, content } = await buildExport(
    file,
    {
      tenantId: context.value.tenantId,
      locale,
      asOf: getBusinessDate({ now: new Date(), timeZone: getServerEnv().BUSINESS_TIME_ZONE }),
    },
    {
      data: createDataTransferRepository(db),
      calendar: createCalendarRepository(db),
      resolutions: createResolutionRepository(db),
      accounts: createAccountRepository(db),
      owners: createOwnerRepository(db),
      coverage: createCoverageRepository(db),
      ownCoverages: createOwnCoverageRepository(db),
    },
  );
  return new NextResponse(content, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${fileName}"`,
      "cache-control": "no-store",
      "x-request-id": requestId,
    },
  });
}
