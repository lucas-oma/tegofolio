// SPDX-License-Identifier: AGPL-3.0-only
import { type CurrencyCode, type IsoDate } from "@tego/core";

/** How far ahead a projection can go. */
export const PROJECTION_YEARS = [1, 5, 10, 20, 30] as const;

/** Today's net worth split by how it's projected, and the deposits' schedule by month. Plain decimals. */
export type ProjectionData = {
  readonly currency: CurrencyCode;
  readonly growing: string;
  readonly property: string;
  readonly fixed: string;
  readonly months: readonly { readonly date: IsoDate; readonly held: string; readonly received: string }[];
};
