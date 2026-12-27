// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from "vitest";

import { buildOpenApiDocument } from "./openapi-document";

describe("buildOpenApiDocument", () => {
  const document = buildOpenApiDocument({ serverUrl: "https://tego.example" });

  it("describes every public endpoint with schemas generated from Zod", () => {
    expect(document.openapi).toBe("3.1.0");
    expect(Object.keys(document.paths)).toEqual([
      "/jurisdictions",
      "/household",
      "/accounts",
      "/positions",
      "/positions/{positionId}/balances/{date}",
      "/positions/{positionId}/prices/{date}",
      "/positions/{positionId}/activities",
      "/activities",
      "/net-worth",
      "/coverage",
      "/coverage/what-if",
      "/alerts",
    ]);
    expect(document.components.schemas.Jurisdiction).toMatchObject({
      type: "object",
      required: expect.arrayContaining(["code", "currency"]) as unknown,
    });
    expect(document.components.schemas.JurisdictionPage).toMatchObject({
      properties: { data: { type: "array" }, nextCursor: { type: ["string", "null"] } },
    });
    expect(document.servers[0]?.url).toBe("https://tego.example/api/v1");
  });

  it("only references schemas that exist", () => {
    const references = [...JSON.stringify(document).matchAll(/"#\/components\/schemas\/(\w+)"/g)].map(
      (match) => match[1],
    );
    for (const reference of references) {
      expect(Object.keys(document.components.schemas)).toContain(reference);
    }
  });
});
