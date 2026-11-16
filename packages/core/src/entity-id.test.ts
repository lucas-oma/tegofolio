// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from "vitest";

import { assertNever } from "./assert-never";
import { parseEntityId } from "./entity-id";
import { err, ok } from "./result";

describe("parseEntityId", () => {
  it("accepts lowercase UUIDs", () => {
    const value = "019a8a0e-7c1d-7b52-9a3e-6f0c2d4e8a11";
    expect(parseEntityId("account", value)).toEqual(ok(value));
  });

  it("rejects malformed ids", () => {
    for (const value of [
      "",
      "123",
      "019A8A0E-7C1D-7B52-9A3E-6F0C2D4E8A11",
      "019a8a0e7c1d7b529a3e6f0c2d4e8a11",
    ]) {
      expect(parseEntityId("tenant", value)).toEqual(
        err({ code: "invalid_entity_id", details: { entity: "tenant", value } }),
      );
    }
  });
});

describe("assertNever", () => {
  it("throws when reached at runtime", () => {
    const unexpected: unknown = "surprise";
    expect(() => assertNever(unexpected as never)).toThrow(/Unexpected value/);
  });
});
