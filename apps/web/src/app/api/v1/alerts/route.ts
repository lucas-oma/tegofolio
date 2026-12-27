// SPDX-License-Identifier: AGPL-3.0-only
import { err, ok, parseCurrencyCode } from "@tego/core";
import { type NextRequest, type NextResponse } from "next/server";

import { getServerEnv } from "../../../../env";
import { createAlertRepository } from "../../../../features/alerts/alert-repository";
import { type AlertsResponse } from "../../../../features/alerts/alert-schemas";
import { refreshAlerts } from "../../../../features/alerts/alert-service";
import { createCoverageDependencies } from "../../../../features/insurance-coverage/create-coverage-dependencies";
import { handleApiRequest } from "../../../../server/api/handle-api-request";
import { getBusinessDate } from "../../../../server/business-date";

export const dynamic = "force-dynamic";

const MAX_ALERTS = 100;

/** `GET /api/v1/alerts`: the household's open alerts, checked against its current data. */
export async function GET(request: NextRequest): Promise<NextResponse> {
  return handleApiRequest(request, async (context, db) => {
    const env = getServerEnv();
    const baseCurrency = parseCurrencyCode(env.DEFAULT_BASE_CURRENCY);
    if (!baseCurrency.ok) return err({ code: "unexpected" });

    const alerts = createAlertRepository(db);
    const asOf = getBusinessDate({ now: new Date(), timeZone: env.BUSINESS_TIME_ZONE });
    const refreshed = await refreshAlerts(context, {
      ...createCoverageDependencies(db, asOf),
      alerts,
      baseCurrency: baseCurrency.value,
    });
    if (!refreshed.ok) return refreshed;
    const open = await alerts.listAlerts(context.tenantId, { isResolved: false, limit: MAX_ALERTS });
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
    return ok(response);
  });
}
