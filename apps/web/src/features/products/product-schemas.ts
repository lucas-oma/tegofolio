// SPDX-License-Identifier: AGPL-3.0-only
import { isCountryCode } from "@tego/core";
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

/** Input to say which country a product is counted under; `null` means none chosen. */
export const setProductCountryInputSchema = z.object({
  positionId: z.uuid(),
  countryCode: z.string().refine(isCountryCode, { error: "invalid_country" }).nullable(),
});
export type SetProductCountryInput = z.infer<typeof setProductCountryInputSchema>;
