// SPDX-License-Identifier: AGPL-3.0-only
import { Decimal } from "@tego/core";
import { describe, expect, it } from "vitest";

import { calculateJsonHash, toJsonValue } from "./to-json-value";

describe("toJsonValue", () => {
  it("writes decimals as exact strings and drops undefined properties", () => {
    expect(
      toJsonValue({ b: new Decimal("0.1"), a: [new Decimal("228300000")], c: undefined, d: null }),
    ).toEqual({
      a: ["228300000"],
      b: "0.1",
      d: null,
    });
  });

  it("sorts keys so equal data has one canonical form", () => {
    expect(JSON.stringify(toJsonValue({ b: 1, a: { d: true, c: "x" } }))).toBe(
      '{"a":{"c":"x","d":true},"b":1}',
    );
  });

  it("rejects values JSON can't represent", () => {
    expect(() => toJsonValue(Number.NaN)).toThrow(TypeError);
    expect(() => toJsonValue(() => 1)).toThrow(TypeError);
  });
});

describe("calculateJsonHash", () => {
  it("is stable across key order and changes with the data", () => {
    const hash = calculateJsonHash({ cap: new Decimal("75"), scope: "per_person_per_institution" });
    expect(hash).toBe(calculateJsonHash({ scope: "per_person_per_institution", cap: new Decimal("75.0") }));
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).not.toBe(calculateJsonHash({ cap: new Decimal("76"), scope: "per_person_per_institution" }));
  });
});
