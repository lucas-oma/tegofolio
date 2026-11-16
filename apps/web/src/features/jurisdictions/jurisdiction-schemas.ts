// SPDX-License-Identifier: AGPL-3.0-only
import { z } from "zod";

/** A jurisdiction as returned by the public API. */
export const jurisdictionSchema = z.object({
  code: z.string().describe("Lowercase ISO 3166-1 alpha-2 code"),
  currency: z.string().describe("ISO 4217 currency code"),
  defaultLocale: z.string(),
  packVersion: z.string(),
  status: z.enum(["draft", "beta", "stable"]),
});

/** A jurisdiction, as typed for services. */
export type Jurisdiction = z.infer<typeof jurisdictionSchema>;
