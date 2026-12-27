// SPDX-License-Identifier: AGPL-3.0-only
import { ACTIVITY_TYPES } from "@tego/core";
import { z } from "zod";

import { moneySchema } from "../../server/api/money-json";

/** A ledger entry, as returned by the public API. */
export const activityResponseSchema = z.object({
  id: z.uuid(),
  accountId: z.uuid(),
  positionId: z.uuid().nullable(),
  type: z.enum(ACTIVITY_TYPES),
  date: z.iso.date(),
  amount: moneySchema,
  quantity: z
    .string()
    .nullable()
    .describe("Decimal string: units bought or sold or, for a split, new units for each old one"),
  fee: moneySchema.nullable(),
  reversesActivityId: z
    .uuid()
    .nullable()
    .describe("Set on a correction: it cancels that entry, and both stay in the list"),
  note: z.string().nullable(),
});
export type ActivityResponse = z.infer<typeof activityResponseSchema>;
