// SPDX-License-Identifier: AGPL-3.0-only
import { type DemoHousehold } from "@tego/jurisdictions-schema";

import { DEMO_CATALOG } from "./demo-catalog.generated";

/** The example household of a jurisdiction (ADR-0032). */
export type DemoCatalogEntry = { readonly jurisdictionCode: string; readonly household: DemoHousehold };

export { type DemoFailure, type DemoHousehold, type DemoProduct } from "@tego/jurisdictions-schema";

/** Jurisdictions with an example household. */
export function listDemoJurisdictions(): readonly string[] {
  return DEMO_CATALOG.map(({ jurisdictionCode }) => jurisdictionCode);
}

export function findDemoHousehold(jurisdictionCode: string): DemoHousehold | undefined {
  return DEMO_CATALOG.find((entry) => entry.jurisdictionCode === jurisdictionCode)?.household;
}
