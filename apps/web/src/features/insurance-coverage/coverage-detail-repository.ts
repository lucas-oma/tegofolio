// SPDX-License-Identifier: AGPL-3.0-only
import { type DepositorExclusion, type DepositPurpose, type TenantId } from "@tego/core";
import { depositorExclusions, householdMembers, instruments, positions, type Database } from "@tego/db";
import { and, eq, isNull } from "drizzle-orm";

/** Facts that change how a scheme treats a deposit or a depositor (ADR-0027), scoped to one household. */
export function createCoverageDetailRepository(db: Database) {
  return {
    async findPositionType(tenantId: TenantId, positionId: string): Promise<string | undefined> {
      const [row] = await db
        .select({ instrumentType: instruments.instrumentType })
        .from(positions)
        .innerJoin(instruments, eq(positions.instrumentId, instruments.id))
        .where(
          and(eq(positions.tenantId, tenantId), eq(positions.id, positionId), isNull(positions.deletedAt)),
        )
        .limit(1);
      return row?.instrumentType;
    },

    async updateDepositPurpose(
      tenantId: TenantId,
      positionId: string,
      depositPurpose: DepositPurpose | null,
    ): Promise<void> {
      await db
        .update(positions)
        .set({ depositPurpose })
        .where(and(eq(positions.tenantId, tenantId), eq(positions.id, positionId)));
    },

    async updateSecondaryMarketAcquisition(
      tenantId: TenantId,
      positionId: string,
      isSecondaryMarketAcquisition: boolean,
    ): Promise<void> {
      await db
        .update(positions)
        .set({ isSecondaryMarketAcquisition })
        .where(and(eq(positions.tenantId, tenantId), eq(positions.id, positionId)));
    },

    async listExclusions(
      tenantId: TenantId,
    ): Promise<{ householdMemberId: string; institutionId: string; exclusion: string }[]> {
      return db
        .select({
          householdMemberId: depositorExclusions.householdMemberId,
          institutionId: depositorExclusions.institutionId,
          exclusion: depositorExclusions.exclusion,
        })
        .from(depositorExclusions)
        .where(eq(depositorExclusions.tenantId, tenantId));
    },

    /** Replaces a member's exclusions at an institution. `false` if the member isn't in the household. */
    async replaceExclusions(
      tenantId: TenantId,
      target: { readonly householdMemberId: string; readonly institutionId: string },
      exclusions: readonly DepositorExclusion[],
    ): Promise<boolean> {
      return db.transaction(async (transaction) => {
        const [member] = await transaction
          .select({ id: householdMembers.id })
          .from(householdMembers)
          .where(
            and(eq(householdMembers.tenantId, tenantId), eq(householdMembers.id, target.householdMemberId)),
          )
          .for("update")
          .limit(1);
        if (member === undefined) return false;
        await transaction
          .delete(depositorExclusions)
          .where(
            and(
              eq(depositorExclusions.tenantId, tenantId),
              eq(depositorExclusions.householdMemberId, target.householdMemberId),
              eq(depositorExclusions.institutionId, target.institutionId),
            ),
          );
        if (exclusions.length > 0) {
          await transaction
            .insert(depositorExclusions)
            .values([...new Set(exclusions)].map((exclusion) => ({ tenantId, ...target, exclusion })));
        }
        return true;
      });
    },
  };
}

export type CoverageDetailRepository = ReturnType<typeof createCoverageDetailRepository>;
