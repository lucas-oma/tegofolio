// SPDX-License-Identifier: AGPL-3.0-only
import { z } from "zod";

/** Default and maximum page sizes for list endpoints (CONTRIBUTING §12: every list is paginated). */
export const DEFAULT_PAGE_SIZE = 50;
export const MAX_PAGE_SIZE = 100;

/** `?cursor=&limit=` for list endpoints. */
export const paginationQuerySchema = z.object({
  cursor: z.string().min(1).max(200).optional(),
  limit: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
});

/** Validated pagination query. */
export type PaginationQuery = z.infer<typeof paginationQuerySchema>;

/** A page of results: `{ data, nextCursor }`; `nextCursor` is `null` on the last page. */
export type Page<T> = { readonly data: readonly T[]; readonly nextCursor: string | null };

/** Builds the page schema for `item`, for validation and OpenAPI. */
export function pageSchema<Item extends z.ZodType>(item: Item) {
  return z.object({ data: z.array(item), nextCursor: z.string().nullable() });
}
