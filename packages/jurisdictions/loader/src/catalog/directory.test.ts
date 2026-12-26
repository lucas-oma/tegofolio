// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from "vitest";

import {
  getDirectoryEntryLabel,
  hasInstitutionDirectory,
  loadInstitutionDirectory,
  searchInstitutionDirectory,
  type DirectoryEntry,
} from "./directory";

const entry = (name: string, place = "Monroe, WI"): DirectoryEntry => ({ name, place, type: "bank" });

describe("searchInstitutionDirectory", () => {
  const entries = [entry("U.S. Bank"), entry("First State Bank", "Mesa, AZ"), entry("First State Bank")];
  const search = (query: string, limit = 8) =>
    searchInstitutionDirectory(entries, query, limit).map(getDirectoryEntryLabel);

  it("ignores case, accents and punctuation", () => {
    expect(search("us BÁNK")).toEqual(["U.S. Bank (Monroe, WI)"]);
  });

  it("matches the start of any word, in the list's order", () => {
    expect(search("sta fir")).toEqual(["First State Bank (Mesa, AZ)", "First State Bank (Monroe, WI)"]);
    expect(search("irst")).toEqual([]);
  });

  it("tells apart the same name by its place", () => {
    expect(search("first state az")).toEqual(["First State Bank (Mesa, AZ)"]);
  });

  it("suggests nothing without a query, and stops at the limit", () => {
    expect(search("  ")).toEqual([]);
    expect(search("bank", 2)).toHaveLength(2);
  });
});

describe("the packs' directories", () => {
  it("has every US bank once, as a type its deposit insurance covers", async () => {
    const entries = await loadInstitutionDirectory("us");
    expect(entries.length).toBeGreaterThan(4000);
    expect(new Set(entries.map((bank) => getDirectoryEntryLabel(bank).toLowerCase())).size).toBe(
      entries.length,
    );
    expect(new Set(entries.map(({ type }) => type))).toEqual(new Set(["bank", "savings_association"]));
    expect(searchInstitutionDirectory(entries, "chase", 1)[0]?.name).toMatch(/^JPMorgan Chase/);
    // Long names must still fit where the app stores them.
    expect(Math.max(...entries.map((bank) => getDirectoryEntryLabel(bank).length))).toBeLessThanOrEqual(120);
  });

  it("has none for a country without one", async () => {
    expect(hasInstitutionDirectory("py")).toBe(false);
    expect(hasInstitutionDirectory("toString")).toBe(false);
    expect(await loadInstitutionDirectory("py")).toEqual([]);
  });
});
