// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from "vitest";

import { OTHER_INSTITUTION, parseAmount, toCalculatorLine, type ProductDraft } from "./product-draft";

const draft: ProductDraft = {
  draftId: "1",
  institutionId: OTHER_INSTITUTION,
  otherName: "  Banco   Uno ",
  otherType: "bank",
  productId: "cda",
  amount: "300.000.000",
  currency: "PYG",
  ownerCount: "1",
  debt: "",
  ownershipCategory: "",
};
const context = { jurisdictionCode: "py", institutions: [], formatLocale: "es-PY" };

describe("parseAmount", () => {
  it("reads amounts in the visitor's language", () => {
    expect(parseAmount("300.000.000", "PYG", "es-PY")).toMatchObject({ currency: "PYG" });
    expect(parseAmount("1,250.50", "USD", "en-US")).toMatchObject({ currency: "USD" });
    expect(parseAmount("  ", "PYG", "es-PY")).toBeUndefined();
  });

  it.each(["abc", "-5", "100,5", "1".repeat(16)])("rejects %s in guaraníes", (text) => {
    expect(parseAmount(text, "PYG", "es-PY")).toBe("invalid");
  });
});

describe("toCalculatorLine", () => {
  it("treats the same name written differently as one institution", () => {
    const first = toCalculatorLine(draft, context);
    const second = toCalculatorLine({ ...draft, otherName: "BANCO UNO" }, context);
    expect(first?.institution).toMatchObject({ name: "Banco Uno", type: "bank", jurisdiction: "py" });
    expect(second?.institution.institutionId).toBe(first?.institution.institutionId);
  });

  it.each([
    { otherName: " " },
    { productId: "" },
    { amount: "" },
    { amount: "x" },
    { debt: "x" },
    { ownerCount: "0" },
    { ownerCount: "1.5" },
  ])("waits while something is missing or invalid: %j", (change) => {
    expect(toCalculatorLine({ ...draft, ...change }, context)).toBeUndefined();
  });
});
