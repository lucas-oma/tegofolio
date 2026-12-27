// SPDX-License-Identifier: AGPL-3.0-only
import { err, ok, type Result } from "@tego/core";
import { z } from "zod";

import { type AppError } from "../domain-error-mapping";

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

/** The page after `query.cursor`, the id of the last item seen. `undefined` if no item has that id. */
export function toPage<T extends { readonly id: string }>(
  items: readonly T[],
  query: PaginationQuery,
): Page<T> | undefined {
  const start = query.cursor === undefined ? 0 : items.findIndex(({ id }) => id === query.cursor) + 1;
  if (query.cursor !== undefined && start === 0) return undefined;
  const data = items.slice(start, start + query.limit);
  return { data, nextCursor: start + query.limit < items.length ? (data.at(-1)?.id ?? null) : null };
}

/** Reads `?cursor=&limit=`. */
export function parsePagination(parameters: URLSearchParams): Result<PaginationQuery, AppError> {
  const query = paginationQuerySchema.safeParse(Object.fromEntries(parameters));
  return query.success
    ? ok(query.data)
    : err({
        code: "invalid_request",
        details: { issues: query.error.issues.map((issue) => issue.path.join(".")) },
      });
}

/** Builds the page schema for `item`, for validation and OpenAPI. */
export function pageSchema<Item extends z.ZodType>(item: Item) {
  return z.object({ data: z.array(item), nextCursor: z.string().nullable() });
}
