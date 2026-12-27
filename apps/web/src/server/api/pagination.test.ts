// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from "vitest";

import { parsePagination, toPage } from "./pagination";

const items = ["a", "b", "c", "d", "e"].map((id) => ({ id }));
const ids = (page: ReturnType<typeof toPage<{ id: string }>>) => page?.data.map(({ id }) => id);

describe("toPage", () => {
  it("walks through every item once", () => {
    const first = toPage(items, { limit: 2 });
    expect(ids(first)).toEqual(["a", "b"]);
    expect(first?.nextCursor).toBe("b");
    const second = toPage(items, { limit: 2, cursor: "b" });
    expect(ids(second)).toEqual(["c", "d"]);
    const last = toPage(items, { limit: 2, cursor: "d" });
    expect(ids(last)).toEqual(["e"]);
    expect(last?.nextCursor).toBeNull();
  });

  it("ends without an empty page when the items fit exactly", () => {
    expect(toPage(items, { limit: 5 })?.nextCursor).toBeNull();
    expect(toPage([], { limit: 5 })).toEqual({ data: [], nextCursor: null });
  });

  it("refuses a cursor it doesn't know instead of starting again", () => {
    expect(toPage(items, { limit: 2, cursor: "z" })).toBeUndefined();
  });
});

describe("parsePagination", () => {
  it("applies the default size and refuses one that's too large", () => {
    expect(parsePagination(new URLSearchParams())).toEqual({ ok: true, value: { limit: 50 } });
    expect(parsePagination(new URLSearchParams("limit=101")).ok).toBe(false);
  });
});
