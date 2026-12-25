// SPDX-License-Identifier: AGPL-3.0-only
import { type CurrencyCode, type TenantId } from "@tego/core";

import { type Database } from "./database";
import { resolutionEvents, resolutionExchangeRates } from "./schema";

type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

/** What is known about a failure beyond its status event (ADR-0028 §2). */
export type ResolutionDetails = {
  readonly acquirerInstitutionId?: string | undefined;
  readonly exchangeRates?:
    | readonly {
        readonly base: CurrencyCode;
        readonly quote: CurrencyCode;
        /** 1 `base` = `rate` `quote`, as a decimal string. */
        readonly rate: string;
      }[]
    | undefined;
};

/** Stores a failure's details next to its status event, in the same transaction. `null` tenant: official. */
export async function recordResolutionDetails(
  transaction: Transaction,
  options: {
    readonly tenantId: TenantId | null;
    readonly statusEventId: string;
    readonly details: ResolutionDetails;
  },
): Promise<void> {
  const { tenantId, statusEventId, details } = options;
  const [resolution] = await transaction
    .insert(resolutionEvents)
    .values({ tenantId, statusEventId, acquirerInstitutionId: details.acquirerInstitutionId ?? null })
    .returning({ id: resolutionEvents.id });
  if (resolution === undefined) throw new Error("Resolution insert returned no row");
  const rates = details.exchangeRates ?? [];
  if (rates.length > 0) {
    await transaction
      .insert(resolutionExchangeRates)
      .values(rates.map((rate) => ({ tenantId, resolutionEventId: resolution.id, ...rate })));
  }
}
