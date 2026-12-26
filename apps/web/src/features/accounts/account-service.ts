// SPDX-License-Identifier: AGPL-3.0-only
import { err, ok, type Result } from "@tego/core";

import { type AppError } from "../../server/domain-error-mapping";
import { type TenantContext } from "../../server/tenant-context";
import { type InstitutionRepository } from "../institutions/institution-repository";
import { type AccountRepository, type AccountSummary } from "./account-repository";
import { type CreateAccountInput, type DeleteAccountInput, type RenameAccountInput } from "./account-schemas";

/** Opens an account owned by the calling member. The institution must be visible to the household. */
export async function createAccount(
  context: TenantContext,
  input: CreateAccountInput,
  repositories: { readonly accounts: AccountRepository; readonly institutions: InstitutionRepository },
): Promise<Result<{ readonly accountId: string }, AppError>> {
  if (input.institutionId !== undefined) {
    const institution = await repositories.institutions.findVisible(context.tenantId, input.institutionId);
    if (institution === undefined) return err({ code: "institution_not_found" });
  }
  const ownerMemberId = await repositories.accounts.findOrCreateMemberForUser(context.tenantId, {
    id: context.userId,
    name: context.userName,
  });
  const accountId = await repositories.accounts.createAccount(context.tenantId, {
    name: input.name,
    kind: input.kind,
    institutionId: input.institutionId ?? null,
    ownerMemberId,
  });
  return ok({ accountId });
}

/** The household's accounts. */
export async function listAccounts(
  context: TenantContext,
  accounts: AccountRepository,
): Promise<Result<AccountSummary[], AppError>> {
  return ok(await accounts.listAccounts(context.tenantId));
}

/** Changes an account's name. */
export async function renameAccount(
  context: TenantContext,
  input: RenameAccountInput,
  accounts: AccountRepository,
): Promise<Result<void, AppError>> {
  const isRenamed = await accounts.renameAccount(context.tenantId, input.accountId, input.name);
  return isRenamed ? ok(undefined) : err({ code: "account_not_found" });
}

/** Deletes an account once it has no products (ADR-0031 §3). */
export async function deleteAccount(
  context: TenantContext,
  input: DeleteAccountInput,
  accounts: AccountRepository,
): Promise<Result<void, AppError>> {
  const outcome = await accounts.deleteAccount(context.tenantId, input.accountId, context.userId);
  return outcome === "deleted" ? ok(undefined) : err({ code: outcome });
}
