// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from "vitest";

import {
  findEffectiveResolution,
  findEffectiveStatusEvent,
  type InstitutionStatusEvent,
} from "./institution-status";
import { parseIsoDate, type IsoDate } from "./iso-date";

function d(value: string): IsoDate {
  const parsed = parseIsoDate(value);
  if (!parsed.ok) throw new Error(value);
  return parsed.value;
}
const event = (
  eventId: string,
  effectiveDate: string,
  isOfficial: boolean,
  status: InstitutionStatusEvent["status"] = "intervened",
): InstitutionStatusEvent => ({ eventId, status, effectiveDate: d(effectiveDate), isOfficial });

describe("findEffectiveStatusEvent (ADR-0016 rule 2)", () => {
  const asOf = d("2026-11-10");

  it("takes the latest by effective date, and ignores later ones", () => {
    const events = [
      event("late", "2026-11-11", true),
      event("new", "2026-11-05", true),
      event("old", "2026-11-01", false),
    ];
    expect(findEffectiveStatusEvent(events, asOf)?.eventId).toBe("new");
    expect(findEffectiveStatusEvent([event("late", "2026-11-11", true)], asOf)).toBeUndefined();
  });

  it("prefers the household's own on the same date, whatever the order", () => {
    const own = event("own", "2026-11-05", false, "active");
    const official = event("official", "2026-11-05", true);
    expect(findEffectiveStatusEvent([own, official], asOf)).toBe(own);
    expect(findEffectiveStatusEvent([official, own], asOf)).toBe(own);
  });

  it("takes the last recorded of two from the same origin and date", () => {
    const events = [event("first", "2026-11-05", true), event("second", "2026-11-05", true)];
    expect(findEffectiveStatusEvent(events, asOf)?.eventId).toBe("second");
  });
});

describe("findEffectiveResolution (ADR-0028 §2)", () => {
  const asOf = d("2026-11-10");
  const failure = event("failure", "2026-11-03", true, "in_resolution");

  it("stays in force through the liquidation, and starts on its date", () => {
    const liquidation = event("liquidation", "2026-11-08", true, "in_liquidation");
    expect(findEffectiveResolution([failure, liquidation], asOf)).toBe(failure);
    expect(findEffectiveResolution([failure], d("2026-11-02"))).toBeUndefined();
    expect(findEffectiveResolution([event("a", "2026-11-03", true)], asOf)).toBeUndefined();
  });

  it("lets a household disagree with an official failure, or correct its date", () => {
    expect(findEffectiveResolution([failure, event("own", "2026-11-03", false, "active")], asOf)).toBe(
      undefined,
    );
    const own = event("own", "2026-11-05", false, "in_resolution");
    expect(findEffectiveResolution([own, failure], asOf)).toBe(own);
  });
});
