// SPDX-License-Identifier: AGPL-3.0-only
import { z } from "zod";

const ownerNameSchema = z.string().trim().min(1).max(120);

/** Input to add a co-owner: an existing household member, a new one, or someone outside the household. */
export const addAccountOwnerInputSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("member"), accountId: z.uuid(), householdMemberId: z.uuid() }),
  z.object({ kind: z.literal("new_member"), accountId: z.uuid(), name: ownerNameSchema }),
  z.object({ kind: z.literal("external"), accountId: z.uuid(), name: ownerNameSchema }),
]);
export type AddAccountOwnerInput = z.infer<typeof addAccountOwnerInputSchema>;

export const removeAccountOwnerInputSchema = z.object({ accountId: z.uuid(), accountOwnerId: z.uuid() });
export type RemoveAccountOwnerInput = z.infer<typeof removeAccountOwnerInputSchema>;
