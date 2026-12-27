// SPDX-License-Identifier: AGPL-3.0-only
import { ACCOUNT_KINDS } from "@tego/core";
import { z } from "zod";

import { type AccountSummary } from "./account-repository";
import { type AccountOwner } from "./owner-repository";

/** An account, as returned by the public API. */
export const accountResponseSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  kind: z.enum(ACCOUNT_KINDS),
  institution: z
    .object({ id: z.uuid(), name: z.string(), jurisdictionCode: z.string() })
    .nullable()
    .describe("null for money kept at no institution"),
  owners: z.array(
    z.object({
      name: z.string(),
      householdMemberId: z.uuid().nullable().describe("null for someone outside the household"),
    }),
  ),
});

export function toAccountResponse(
  { id, name, kind, institution }: AccountSummary,
  owners: readonly AccountOwner[],
) {
  return {
    id,
    name,
    kind,
    institution,
    owners: owners
      .filter(({ accountId }) => accountId === id)
      .map((owner) => ({ name: owner.name, householdMemberId: owner.householdMemberId })),
  };
}
