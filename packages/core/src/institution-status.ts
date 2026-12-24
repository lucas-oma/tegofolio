// SPDX-License-Identifier: AGPL-3.0-only
import { type IsoDate } from "./iso-date";
import { type InstitutionStatus } from "./ledger-vocabulary";

/** A status recorded for an institution, officially or by the household for itself. */
export type InstitutionStatusEvent = {
  readonly eventId: string;
  readonly status: InstitutionStatus;
  readonly effectiveDate: IsoDate;
  readonly isOfficial: boolean;
};

/**
 * The event that sets an institution's status for a household on `asOf` (ADR-0016 rule 2): the latest by
 * effective date; on the same date the household's own wins; otherwise the last one recorded. Takes one
 * institution's events that haven't been retracted, in the order they were recorded.
 */
export function findEffectiveStatusEvent(
  events: readonly InstitutionStatusEvent[],
  asOf: IsoDate,
): InstitutionStatusEvent | undefined {
  let effective: InstitutionStatusEvent | undefined;
  for (const event of events) {
    if (event.effectiveDate > asOf) continue;
    const isNewer = effective === undefined || event.effectiveDate > effective.effectiveDate;
    const isSameDate = effective?.effectiveDate === event.effectiveDate;
    const yieldsToOwn = event.isOfficial && effective?.isOfficial === false;
    if (isNewer || (isSameDate && !yieldsToOwn)) effective = event;
  }
  return effective;
}
