// SPDX-License-Identifier: AGPL-3.0-only
import { isCurrencyCode, PHYSICAL_ASSET_TYPES, type CurrencyCode } from "@tego/core";
import { z } from "zod";

/** Non-negative decimal written as text; never a float. */
const decimalAmount = z
  .string()
  .trim()
  .regex(/^\d+(\.\d+)?$/);
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const name = z.string().trim().min(1).max(120);

/** Input to add a house, a car, a watch… with its value on a date. */
export const addPhysicalAssetInputSchema = z.object({
  instrumentType: z.enum(PHYSICAL_ASSET_TYPES),
  name,
  currency: z
    .string()
    .refine((value): value is CurrencyCode => isCurrencyCode(value), { error: "invalid_currency" }),
  value: decimalAmount,
  asOfDate: isoDate,
});
export type AddPhysicalAssetInput = z.infer<typeof addPhysicalAssetInputSchema>;

/** Input to record what an asset is worth on a date. */
export const recordAssetValueInputSchema = z.object({
  assetId: z.uuid(),
  value: decimalAmount,
  asOfDate: isoDate,
});
export type RecordAssetValueInput = z.infer<typeof recordAssetValueInputSchema>;

/** Input to record that an asset was sold. */
export const sellPhysicalAssetInputSchema = z.object({
  assetId: z.uuid(),
  soldOn: isoDate,
  /** What was received for all of it, costs already taken off. */
  amount: decimalAmount,
  /** The product the money went to, if the person says so. */
  moneyPositionId: z.uuid().optional(),
});
export type SellPhysicalAssetInput = z.infer<typeof sellPhysicalAssetInputSchema>;

/** Input to undo an asset's sale. */
export const undoAssetSaleInputSchema = z.object({ assetId: z.uuid() });
export type UndoAssetSaleInput = z.infer<typeof undoAssetSaleInputSchema>;

/** Input to rename an asset. */
export const renamePhysicalAssetInputSchema = z.object({ assetId: z.uuid(), name });
export type RenamePhysicalAssetInput = z.infer<typeof renamePhysicalAssetInputSchema>;

/** Input to delete an asset. */
export const deletePhysicalAssetInputSchema = z.object({ assetId: z.uuid() });
export type DeletePhysicalAssetInput = z.infer<typeof deletePhysicalAssetInputSchema>;
