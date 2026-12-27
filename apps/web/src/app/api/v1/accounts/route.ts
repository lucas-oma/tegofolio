// SPDX-License-Identifier: AGPL-3.0-only
import { err, ok } from "@tego/core";
import { type NextRequest, type NextResponse } from "next/server";

import { createAccountRepository } from "../../../../features/accounts/account-repository";
import { toAccountResponse } from "../../../../features/accounts/account-response";
import { createOwnerRepository } from "../../../../features/accounts/owner-repository";
import { handleApiRequest } from "../../../../server/api/handle-api-request";
import { parsePagination, toPage } from "../../../../server/api/pagination";

export const dynamic = "force-dynamic";

/** `GET /api/v1/accounts?cursor=&limit=`: the household's accounts and their owners. */
export async function GET(request: NextRequest): Promise<NextResponse> {
  return handleApiRequest(request, async ({ tenantId }, db) => {
    const query = parsePagination(request.nextUrl.searchParams);
    if (!query.ok) return query;
    const accounts = await createAccountRepository(db).listAccounts(tenantId);
    const page = toPage(accounts, query.value);
    if (page === undefined) return err({ code: "invalid_request", details: { issues: ["cursor"] } });
    const owners = await createOwnerRepository(db).listAccountOwners(tenantId);
    return ok({ ...page, data: page.data.map((account) => toAccountResponse(account, owners)) });
  });
}
