// SPDX-License-Identifier: AGPL-3.0-only
import { err, ok, parseCurrencyCode } from "@tego/core";
import { type NextRequest, type NextResponse } from "next/server";

import { getServerEnv } from "../../../../env";
import { createFxRateRepository } from "../../../../features/fx/fx-rate-repository";
import { getHouseholdCoverage } from "../../../../features/insurance-coverage/coverage-service";
import { createCoverageDependencies } from "../../../../features/insurance-coverage/create-coverage-dependencies";
import { toNetWorthResponse } from "../../../../features/net-worth/net-worth-response";
import { getNetWorth } from "../../../../features/net-worth/net-worth-service";
import { handleApiRequest } from "../../../../server/api/handle-api-request";
import { getBusinessDate } from "../../../../server/business-date";

export const dynamic = "force-dynamic";

/** `GET /api/v1/net-worth`: the household's net worth today, in the main currency. */
export async function GET(request: NextRequest): Promise<NextResponse> {
  return handleApiRequest(request, async (context, db) => {
    const env = getServerEnv();
    const baseCurrency = parseCurrencyCode(env.DEFAULT_BASE_CURRENCY);
    if (!baseCurrency.ok) return err({ code: "unexpected" });
    const asOf = getBusinessDate({ now: new Date(), timeZone: env.BUSINESS_TIME_ZONE });
    const coverage = await getHouseholdCoverage(context, createCoverageDependencies(db, asOf));
    if (!coverage.ok) return coverage;
    const netWorth = await getNetWorth(context, coverage.value, {
      baseCurrency: baseCurrency.value,
      fxRates: createFxRateRepository(db),
    });
    return netWorth.ok ? ok(toNetWorthResponse(netWorth.value, asOf)) : netWorth;
  });
}
