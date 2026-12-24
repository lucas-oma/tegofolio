// SPDX-License-Identifier: AGPL-3.0-only
import { parseCurrencyCode } from "@tego/core";
import { type NextRequest, type NextResponse } from "next/server";
import { v7 as uuidv7 } from "uuid";

import { getServerEnv } from "../../../../env";
import { createAlertRepository } from "../../../../features/alerts/alert-repository";
import { type AlertsResponse } from "../../../../features/alerts/alert-schemas";
import { refreshAlerts } from "../../../../features/alerts/alert-service";
import { createHouseholdRepository } from "../../../../features/households/household-repository";
import { createCoverageDependencies } from "../../../../features/insurance-coverage/create-coverage-dependencies";
import { respondWithError, respondWithJson } from "../../../../server/api/api-response";
import { getAuth } from "../../../../server/auth/get-auth";
import { getBusinessDate } from "../../../../server/business-date";
import { getDatabase } from "../../../../server/database";
import { resolveTenantContext } from "../../../../server/tenant-context";

export const dynamic = "force-dynamic";

const MAX_ALERTS = 100;

/** `GET /api/v1/alerts`: the household's open alerts, checked against its current data. */
export async function GET(request: NextRequest): Promise<NextResponse> {
  const requestId = uuidv7();
  const db = getDatabase();
  const env = getServerEnv();
  const context = await resolveTenantContext({
    auth: getAuth(),
    households: createHouseholdRepository(db),
    headers: request.headers,
  });
  if (!context.ok) return respondWithError(context.error, requestId);
  const baseCurrency = parseCurrencyCode(env.DEFAULT_BASE_CURRENCY);
  if (!baseCurrency.ok) return respondWithError({ code: "unexpected" }, requestId);

  const alerts = createAlertRepository(db);
  const asOf = getBusinessDate({ now: new Date(), timeZone: env.BUSINESS_TIME_ZONE });
  const refreshed = await refreshAlerts(context.value, {
    ...createCoverageDependencies(db, asOf),
    alerts,
    baseCurrency: baseCurrency.value,
  });
  if (!refreshed.ok) return respondWithError(refreshed.error, requestId);
  const open = await alerts.listAlerts(context.value.tenantId, { isResolved: false, limit: MAX_ALERTS });
  const response: AlertsResponse = {
    data: open.map(({ id, rule, institutionName, memberName, positionId, details, openedOn, isRead }) => ({
      id,
      rule,
      institutionName,
      memberName,
      positionId,
      details,
      openedOn,
      isRead,
    })),
  };
  return respondWithJson(response, requestId);
}
