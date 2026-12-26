// SPDX-License-Identifier: AGPL-3.0-only
import { parseCurrencyCode, parseIsoDate } from "@tego/core";
import { type NextRequest, type NextResponse } from "next/server";
import { v7 as uuidv7 } from "uuid";

import { getServerEnv } from "../../../../env";
import { createExposureBatch } from "../../../../features/alerts/exposure-job";
import { createReconcileBatch } from "../../../../features/fixed-income/reconcile-job";
import { createOfficialFxBatch } from "../../../../features/fx/official-fx";
import { createDailyPriceBatch } from "../../../../features/investments/market-data";
import { respondWithError, respondWithJson } from "../../../../server/api/api-response";
import { getBusinessDate } from "../../../../server/business-date";
import { createCronJobs, isCronJobName } from "../../../../server/cron/cron-jobs";
import { isAuthorizedCronRequest } from "../../../../server/cron/is-authorized-cron-request";
import { runCronJob } from "../../../../server/cron/run-cron-job";
import { getDatabase } from "../../../../server/database";
import { getLogger } from "../../../../server/get-logger";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

type CronRouteContext = { readonly params: Promise<{ job: string }> };

/**
 * `GET /api/cron/<job>[?asOf=YYYY-MM-DD]`, called by the scheduler (the hosted scheduler in the cloud, the
 * `cron` container when self-hosted) with `Authorization: Bearer $CRON_SECRET`.
 */
export async function GET(request: NextRequest, { params }: CronRouteContext): Promise<NextResponse> {
  const requestId = uuidv7();
  const env = getServerEnv();
  if (!isAuthorizedCronRequest(request.headers, env.CRON_SECRET)) {
    return respondWithError({ code: "unauthenticated" }, requestId);
  }
  const { job } = await params;
  if (!isCronJobName(job)) {
    return respondWithError({ code: "not_found" }, requestId);
  }
  const requestedAsOf = request.nextUrl.searchParams.get("asOf");
  const parsedAsOf = requestedAsOf === null ? undefined : parseIsoDate(requestedAsOf);
  if (parsedAsOf !== undefined && !parsedAsOf.ok) {
    return respondWithError({ code: "invalid_request", details: { field: "asOf" } }, requestId);
  }
  const asOf = parsedAsOf?.value ?? getBusinessDate({ now: new Date(), timeZone: env.BUSINESS_TIME_ZONE });

  const baseCurrency = parseCurrencyCode(env.DEFAULT_BASE_CURRENCY);
  if (!baseCurrency.ok) {
    return respondWithError({ code: "unexpected", details: { field: "DEFAULT_BASE_CURRENCY" } }, requestId);
  }

  const summary = await runCronJob({
    job: createCronJobs({
      fx: createOfficialFxBatch(getDatabase(), getServerEnv()),
      prices: createDailyPriceBatch(getDatabase(), env),
      reconcile: createReconcileBatch(getDatabase()),
      exposure: createExposureBatch(getDatabase(), baseCurrency.value),
    })[job],
    asOf,
    logger: getLogger().child({ requestId }),
  });
  return summary.hasError
    ? respondWithError({ code: "unexpected", details: { ...summary } }, requestId)
    : respondWithJson(summary, requestId);
}
