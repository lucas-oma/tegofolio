// SPDX-License-Identifier: AGPL-3.0-only

/** The subset of `fetch` providers use, so tests can inject a fake. */
export type FetchFunction = (input: string, init?: RequestInit) => Promise<Response>;
