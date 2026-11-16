// SPDX-License-Identifier: AGPL-3.0-only
import { ok } from "@tego/core";
import { describe, expect, it } from "vitest";

import { createProviderRegistry } from "./provider-registry";
import { type FxProvider, type Notifier } from "./provider-types";

const fakeFx = (id: string): FxProvider => ({
  id,
  kind: "fx",
  fetchRates: () => Promise.resolve(ok([])),
});

const fakeNotifier: Notifier = {
  id: "test_notifier",
  kind: "notifier",
  send: () => Promise.resolve(ok(undefined)),
};

describe("createProviderRegistry", () => {
  it("lists and finds providers by kind", () => {
    const registry = createProviderRegistry([fakeFx("central_bank_fx"), fakeNotifier, fakeFx("market_fx")]);
    if (!registry.ok) throw new Error(registry.error.code);
    expect(registry.value.list("fx").map(({ id }) => id)).toEqual(["central_bank_fx", "market_fx"]);
    expect(registry.value.find("notifier", "test_notifier")?.id).toBe("test_notifier");
    expect(registry.value.find("fx", "test_notifier")).toBeUndefined();
    expect(registry.value.list("valuation")).toEqual([]);
  });

  it("rejects duplicate ids, since ids are recorded as the source of every value", () => {
    expect(createProviderRegistry([fakeFx("same"), fakeFx("same")])).toEqual({
      ok: false,
      error: { code: "duplicate_provider_id", providerId: "same" },
    });
  });
});
