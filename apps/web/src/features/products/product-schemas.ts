// SPDX-License-Identifier: AGPL-3.0-only
import { z } from "zod";

/** Input to rename a product. */
export const renameProductInputSchema = z.object({
  positionId: z.uuid(),
  name: z.string().trim().min(1).max(120),
});
export type RenameProductInput = z.infer<typeof renameProductInputSchema>;

/** Input to delete a product. */
export const deleteProductInputSchema = z.object({ positionId: z.uuid() });
export type DeleteProductInput = z.infer<typeof deleteProductInputSchema>;

/** Input to say who owes a product; `null` means the account's own institution. */
export const setProductIssuerInputSchema = z.object({
  positionId: z.uuid(),
  issuerInstitutionId: z.uuid().nullable(),
});
export type SetProductIssuerInput = z.infer<typeof setProductIssuerInputSchema>;
