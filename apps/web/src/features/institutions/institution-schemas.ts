// SPDX-License-Identifier: AGPL-3.0-only
import { INSTITUTION_TYPES } from "@tego/core";
import { z } from "zod";

/** Input to add an institution that isn't in the official list (private to the household). */
export const addInstitutionInputSchema = z.object({
  name: z.string().trim().min(2).max(120),
  type: z.enum(INSTITUTION_TYPES),
  jurisdictionCode: z.string().regex(/^[a-z]{2}$/),
});
export type AddInstitutionInput = z.infer<typeof addInstitutionInputSchema>;
