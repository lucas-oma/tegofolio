// SPDX-License-Identifier: AGPL-3.0-only
import { type DemoHousehold } from "@tego/jurisdictions-schema";
import { describe, expect, it } from "vitest";

import { checkDemoHousehold } from "./check-demo-household";
import { loadJurisdictionRegistry } from "./load-jurisdiction-registry";

async function loadPack() {
  const loaded = await loadJurisdictionRegistry({});
  if (!loaded.ok) throw new Error("invalid packs");
  const pack = loaded.value.find(({ manifest }) => manifest.code === "py");
  if (pack?.demo === undefined) throw new Error("no example");
  return { pack, demo: pack.demo };
}

/** The messages of what's wrong after `change`. */
async function check(change: (demo: DemoHousehold) => DemoHousehold): Promise<string[]> {
  const { pack, demo } = await loadPack();
  return checkDemoHousehold(change(demo), pack).map(({ message }) => message);
}

describe("example households", () => {
  it("accepts the committed one", async () => {
    expect(await check((demo) => demo)).toEqual([]);
  });

  it("rejects a real institution, whatever its capitals", async () => {
    const { pack } = await loadPack();
    const real = pack.institutions[0]?.name.toUpperCase() ?? "";
    const messages = await check((demo) => ({
      ...demo,
      institutions: demo.institutions.map((institution, index) =>
        index === 0 ? { ...institution, name: { es: real, en: "Example" } } : institution,
      ),
    }));
    expect(messages).toEqual(["Example institutions are invented, never real ones"]);
  });

  it("rejects missing languages and unknown names", async () => {
    expect(await check((demo) => ({ ...demo, householdName: { es: "Ejemplo" } }))).toEqual(["Missing text"]);
    const messages = await check((demo) => ({
      ...demo,
      accounts: demo.accounts.map((account) => ({ ...account, institution: "nowhere" })),
    }));
    expect(new Set(messages)).toEqual(new Set(['Unknown institution "nowhere"']));
  });

  it("rejects payments before the failure", async () => {
    const messages = await check((demo) => ({
      ...demo,
      failures: demo.failures.map((failure) => ({ ...failure, daysAgo: 1 })),
    }));
    expect(new Set(messages)).toEqual(new Set(["Before the failure"]));
  });
});
