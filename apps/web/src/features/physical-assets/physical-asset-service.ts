// SPDX-License-Identifier: AGPL-3.0-only
import { err, ok, parseIsoDate, type Result } from "@tego/core";

import { type AppError } from "../../server/domain-error-mapping";
import { type TenantContext } from "../../server/tenant-context";
import { type AccountRepository } from "../accounts/account-repository";
import { type BalanceRepository } from "../balances/balance-repository";
import {
  type AssetValue,
  type PhysicalAsset,
  type PhysicalAssetRepository,
} from "./physical-asset-repository";
import {
  type AddPhysicalAssetInput,
  type DeletePhysicalAssetInput,
  type RecordAssetValueInput,
  type RenamePhysicalAssetInput,
} from "./physical-asset-schemas";

export type PhysicalAssetWithValues = PhysicalAsset & {
  /** Newest first. */
  readonly values: readonly AssetValue[];
};

/** Adds an asset owned by the calling member, with its value on a date. */
export async function addPhysicalAsset(
  context: TenantContext,
  input: AddPhysicalAssetInput,
  repositories: { readonly accounts: AccountRepository; readonly assets: PhysicalAssetRepository },
): Promise<Result<{ readonly assetId: string }, AppError>> {
  const asOfDate = parseIsoDate(input.asOfDate);
  if (!asOfDate.ok) return err({ code: "invalid_request" });
  const ownerMemberId = await repositories.accounts.findOrCreateMemberForUser(context.tenantId, {
    id: context.userId,
    name: context.userName,
  });
  const assetId = await repositories.assets.addAsset(context.tenantId, {
    ownerMemberId,
    instrumentType: input.instrumentType,
    name: input.name,
    currency: input.currency,
    principalAmount: input.value,
    asOfDate: asOfDate.value,
    alias: null,
    issuerInstitutionId: null,
    accruedInterestAmount: null,
    overdueAmount: null,
    maturityDate: null,
    annualRate: null,
  });
  return ok({ assetId });
}

/** The household's assets. */
export async function listPhysicalAssets(
  context: TenantContext,
  assets: PhysicalAssetRepository,
): Promise<Result<PhysicalAsset[], AppError>> {
  return ok(await assets.listAssets(context.tenantId));
}

/** An asset with every value recorded for it. */
export async function getPhysicalAsset(
  context: TenantContext,
  assetId: string,
  assets: PhysicalAssetRepository,
): Promise<Result<PhysicalAssetWithValues, AppError>> {
  const asset = await assets.findAsset(context.tenantId, assetId);
  if (asset === undefined) return err({ code: "not_found" });
  return ok({ ...asset, values: await assets.listValues(context.tenantId, asset.positionId) });
}

/** Records what an asset is worth on a date; a second value on the same date replaces the first. */
export async function recordAssetValue(
  context: TenantContext,
  input: RecordAssetValueInput,
  repositories: { readonly assets: PhysicalAssetRepository; readonly balances: BalanceRepository },
): Promise<Result<void, AppError>> {
  const asOfDate = parseIsoDate(input.asOfDate);
  if (!asOfDate.ok) return err({ code: "invalid_request" });
  const asset = await repositories.assets.findAsset(context.tenantId, input.assetId);
  if (asset === undefined) return err({ code: "not_found" });
  const isRecorded = await repositories.balances.recordSnapshot(context.tenantId, asset.positionId, {
    asOfDate: asOfDate.value,
    principalAmount: input.value,
    accruedInterestAmount: null,
    overdueAmount: null,
  });
  return isRecorded ? ok(undefined) : err({ code: "not_found" });
}

/** Changes an asset's name. */
export async function renamePhysicalAsset(
  context: TenantContext,
  input: RenamePhysicalAssetInput,
  assets: PhysicalAssetRepository,
): Promise<Result<void, AppError>> {
  const asset = await assets.findAsset(context.tenantId, input.assetId);
  if (asset === undefined) return err({ code: "not_found" });
  await assets.rename(context.tenantId, asset, input.name);
  return ok(undefined);
}

/** Deletes an asset: it stops counting on every date. */
export async function deletePhysicalAsset(
  context: TenantContext,
  input: DeletePhysicalAssetInput,
  assets: PhysicalAssetRepository,
): Promise<Result<void, AppError>> {
  const asset = await assets.findAsset(context.tenantId, input.assetId);
  if (asset === undefined) return err({ code: "not_found" });
  await assets.delete(context.tenantId, asset, context.userId);
  return ok(undefined);
}
