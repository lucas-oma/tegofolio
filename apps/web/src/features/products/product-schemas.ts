// SPDX-License-Identifier: AGPL-3.0-only
import { z } from "zod";

/** Input to say who owes a product; `null` means the account's own institution. */
export const setProductIssuerInputSchema = z.object({
  positionId: z.uuid(),
  issuerInstitutionId: z.uuid().nullable(),
});
export type SetProductIssuerInput = z.infer<typeof setProductIssuerInputSchema>;
