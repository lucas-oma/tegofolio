// SPDX-License-Identifier: AGPL-3.0-only
import { type Brand } from "./brand";
import { type DomainError } from "./domain-error";
import { err, ok, type Result } from "./result";

/**
 * Entities with their own identifier. Adding a kind here creates a new id type that can't be confused
 * with the others.
 */
export type EntityKind =
  | "tenant"
  | "user"
  | "household_member"
  | "institution"
  | "account"
  | "instrument"
  | "position"
  | "activity"
  | "expected_cashflow"
  | "resolution_event"
  | "insurance_payout"
  | "claim_asset"
  | "fx_rate";

/** A UUID (v7, generated outside core) that identifies one entity of kind `Kind`. */
export type EntityId<Kind extends EntityKind> = Brand<string, `${Kind}_id`>;

export type TenantId = EntityId<"tenant">;
export type UserId = EntityId<"user">;
export type HouseholdMemberId = EntityId<"household_member">;
export type InstitutionId = EntityId<"institution">;
export type AccountId = EntityId<"account">;
export type InstrumentId = EntityId<"instrument">;
export type PositionId = EntityId<"position">;
export type ActivityId = EntityId<"activity">;
export type ExpectedCashflowId = EntityId<"expected_cashflow">;
export type ResolutionEventId = EntityId<"resolution_event">;
export type InsurancePayoutId = EntityId<"insurance_payout">;
export type ClaimAssetId = EntityId<"claim_asset">;
export type FxRateId = EntityId<"fx_rate">;

/** Returned when a value isn't a lowercase canonical UUID. */
export type InvalidEntityIdError = DomainError<"invalid_entity_id">;

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Validates an id for `entity` (lowercase canonical UUID form). */
export function parseEntityId<Kind extends EntityKind>(
  entity: Kind,
  value: string,
): Result<EntityId<Kind>, InvalidEntityIdError> {
  if (!UUID_PATTERN.test(value)) {
    return err({ code: "invalid_entity_id", details: { entity, value } });
  }
  // Brand boundary: the format was validated just above.
  // eslint-disable-next-line @typescript-eslint/consistent-type-assertions
  return ok(value as EntityId<Kind>);
}
