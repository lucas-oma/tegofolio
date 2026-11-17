// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from "vitest";

import { getInstrumentAliasLabel, listInstrumentAliases } from "./index";

describe("pack catalog", () => {
  it("lists each jurisdiction's local product names with their core types", () => {
    expect(listInstrumentAliases("py")).toContainEqual({ id: "cda", instrumentType: "time_deposit" });
    expect(listInstrumentAliases("us")).toContainEqual({
      id: "certificate_of_deposit",
      instrumentType: "time_deposit",
    });
    expect(listInstrumentAliases("zz")).toEqual([]);
  });

  it("labels products in the requested language, falling back to the pack's default", () => {
    expect(
      getInstrumentAliasLabel({ jurisdictionCode: "py", aliasKey: "caja_de_ahorro", language: "es" }),
    ).toBe("Caja de ahorro");
    // The PY pack has no English labels yet, so its Spanish ones are used.
    expect(
      getInstrumentAliasLabel({ jurisdictionCode: "py", aliasKey: "caja_de_ahorro", language: "en" }),
    ).toBe("Caja de ahorro");
    expect(
      getInstrumentAliasLabel({ jurisdictionCode: "py", aliasKey: "unknown", language: "es" }),
    ).toBeUndefined();
  });
});
