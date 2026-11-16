// SPDX-License-Identifier: AGPL-3.0-only
import { z } from "zod";

/** The caller's household, as returned by the public API. */
export const householdResponseSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  role: z.enum(["owner", "admin", "member"]),
});
