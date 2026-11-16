// SPDX-License-Identifier: AGPL-3.0-only
import { z } from "zod";

/** The error envelope, for OpenAPI (CONTRIBUTING §16.9). */
export const errorBodySchema = z.object({
  error: z.object({
    code: z.string().describe("snake_case error code; the UI message key is errors.<code>"),
    message: z.string(),
    details: z.unknown(),
  }),
});
