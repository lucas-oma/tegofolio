// SPDX-License-Identifier: AGPL-3.0-only
import { type IsoDate } from "@tego/core";
import { positions } from "@tego/db";
import { gt, isNull, or, type SQL } from "drizzle-orm";

/** Positions still open: today, or at the end of a past day if one is given. */
export const isOpenOn = (pastDate: IsoDate | undefined): SQL | undefined =>
  pastDate === undefined
    ? isNull(positions.closedOn)
    : or(isNull(positions.closedOn), gt(positions.closedOn, pastDate));
