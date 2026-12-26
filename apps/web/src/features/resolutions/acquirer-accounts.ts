// SPDX-License-Identifier: AGPL-3.0-only
import { type TenantId } from "@tego/core";
import { accountOwners, accounts, positions, type Database } from "@tego/db";
import { and, eq, isNull } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

export type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

/**
 * The account at the acquirer for money leaving `sourceAccountId`, with the same owners: the one an earlier
 * transfer opened, or a new one. Its ownership category isn't kept, since each scheme has its own.
 */
export async function openAcquirerAccount(
  transaction: Transaction,
  tenantId: TenantId,
  input: {
    readonly sourceAccountId: string;
    readonly acquirerInstitutionId: string;
    readonly accountName: string | undefined;
  },
): Promise<string> {
  const source = alias(positions, "source");
  const [opened] = await transaction
    .select({ id: accounts.id })
    .from(positions)
    .innerJoin(source, eq(positions.transferredFromPositionId, source.id))
    .innerJoin(accounts, eq(positions.accountId, accounts.id))
    .where(
      and(
        eq(positions.tenantId, tenantId),
        isNull(positions.deletedAt),
        eq(source.accountId, input.sourceAccountId),
        eq(accounts.institutionId, input.acquirerInstitutionId),
        isNull(accounts.deletedAt),
      ),
    )
    .limit(1);
  if (opened !== undefined) return opened.id;

  const [previous] = await transaction
    .select()
    .from(accounts)
    .where(and(eq(accounts.tenantId, tenantId), eq(accounts.id, input.sourceAccountId)))
    .limit(1);
  if (previous === undefined) throw new Error("Account not found in this household");
  const [account] = await transaction
    .insert(accounts)
    .values({
      tenantId,
      institutionId: input.acquirerInstitutionId,
      name: input.accountName ?? previous.name,
      kind: previous.kind === "other" ? "bank" : previous.kind,
      trackingMode: previous.trackingMode,
    })
    .returning({ id: accounts.id });
  if (account === undefined) throw new Error("Account insert returned no row");
  const owners = await transaction
    .select()
    .from(accountOwners)
    .where(and(eq(accountOwners.tenantId, tenantId), eq(accountOwners.accountId, previous.id)))
    .orderBy(accountOwners.createdAt, accountOwners.id);
  for (const { householdMemberId, externalName, shareType, shareValue } of owners) {
    await transaction
      .insert(accountOwners)
      .values({ tenantId, accountId: account.id, householdMemberId, externalName, shareType, shareValue });
  }
  return account.id;
}

/** Removes a transferred product, and its account if nothing else is left in it. */
export async function removeTransferredPosition(
  transaction: Transaction,
  tenantId: TenantId,
  { positionId, accountId }: { readonly positionId: string; readonly accountId: string },
): Promise<void> {
  await transaction
    .update(positions)
    .set({ deletedAt: new Date() })
    .where(and(eq(positions.tenantId, tenantId), eq(positions.id, positionId)));
  const left = await transaction
    .select({ id: positions.id })
    .from(positions)
    .where(
      and(eq(positions.tenantId, tenantId), eq(positions.accountId, accountId), isNull(positions.deletedAt)),
    )
    .limit(1);
  if (left.length > 0) return;
  await transaction
    .update(accounts)
    .set({ deletedAt: new Date() })
    .where(and(eq(accounts.tenantId, tenantId), eq(accounts.id, accountId)));
}
