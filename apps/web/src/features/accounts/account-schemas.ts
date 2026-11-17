// SPDX-License-Identifier: AGPL-3.0-only
import { ACCOUNT_KINDS } from "@tego/core";
import { z } from "zod";

/** Input to open an account (balances-only tracking by default, ADR-0009). */
export const createAccountInputSchema = z.object({
  name: z.string().trim().min(1).max(120),
  kind: z.enum(ACCOUNT_KINDS),
  /** Omitted for cash at home. */
  institutionId: z.uuid().optional(),
});
export type CreateAccountInput = z.infer<typeof createAccountInputSchema>;
