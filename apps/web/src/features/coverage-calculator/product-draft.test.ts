// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from "vitest";

import { OTHER_INSTITUTION, toCalculatorLine, type ProductDraft } from "./product-draft";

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
