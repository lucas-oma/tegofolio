// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from "vitest";

import { MAX_BODY_BYTES, readBodyText, readJsonBody } from "./read-json-body";

const post = (body?: BodyInit) =>
  new Request("https://tego.example", { method: "POST", ...(body === undefined ? {} : { body }) });

describe("readJsonBody", () => {
  it("reads JSON, accents included", async () => {
    expect(await readJsonBody(post('{"note":"año"}'))).toEqual({ ok: true, value: { note: "año" } });
  });

  it("refuses what isn't JSON", async () => {
    for (const body of [undefined, "", "{", "a=1", new Uint8Array([0xff, 0xfe])]) {
      expect((await readJsonBody(post(body))).ok).toBe(false);
    }
  });

  it("stops reading a body that's too large", async () => {
    let chunks = 0;
    const endless = new ReadableStream({
      pull(controller) {
        chunks += 1;
        controller.enqueue(new Uint8Array(1000).fill(32));
      },
    });
    const request = new Request("https://tego.example", {
      method: "POST",
      body: endless,
      duplex: "half",
    } as RequestInit);
    expect((await readJsonBody(request)).ok).toBe(false);
    expect(chunks).toBeLessThan(MAX_BODY_BYTES / 1000 + 5);
  });
});

describe("readBodyText", () => {
  it("stops at its limit, whether or not the size was announced", async () => {
    expect(await readBodyText(post("12345"), 5)).toEqual({ text: "12345" });
    expect(await readBodyText(post("123456"), 5)).toBe("too_large");
    const announced = new Request("http://localhost", {
      method: "POST",
      headers: { "content-length": "6" },
      body: "1",
    });
    expect(await readBodyText(announced, 5)).toBe("too_large");
  });
});
