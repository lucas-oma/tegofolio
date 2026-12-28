// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from "vitest";

import { checkSameStructure, compileGuide } from "./compile-guide";
import { GUIDE_TOPICS } from "./guide-types";

const LABEL = "[unconfirmed]";
const sections = (bodies: Partial<Record<(typeof GUIDE_TOPICS)[number], string>> = {}) =>
  GUIDE_TOPICS.map(
    (slug, index) => `## ${String(index + 1)}. Topic ${slug}\n\n${bodies[slug] ?? "Text."}`,
  ).join("\n\n");
const compile = (introduction: string, bodies?: Parameters<typeof sections>[0]) =>
  compileGuide(`# Guide\n\n${introduction}\n\n${sections(bodies)}\n`, LABEL);
const text = (value: string) => ({ type: "text", text: value });

describe("compileGuide", () => {
  it("makes one topic per numbered section, without the number", () => {
    const guide = compile("Hello.");
    expect(guide.title).toBe("Guide");
    expect(guide.introduction).toEqual([{ type: "paragraph", children: [text("Hello.")] }]);
    expect(guide.topics.map(({ slug, title }) => [slug, title])).toEqual(
      GUIDE_TOPICS.map((slug) => [slug, `Topic ${slug}`]),
    );
  });

  it("leaves out notes that link to the repository, and the contents list", () => {
    const guide = compile(
      "_[Other language](how-it-works.es.md)_\n\n1. [Accounts](#1-topic-accounts)\n\nKept. _Design note: [x](adr/1.md)._ Also kept.",
    );
    expect(guide.introduction).toEqual([{ type: "paragraph", children: [text("Kept. Also kept.")] }]);
  });

  it("reads emphasis, the unconfirmed mark, and characters as typed", () => {
    const guide = compile("**Bold** & <b> _soft_ **[unconfirmed]**: `code`.".replace("<b> ", ""));
    expect(guide.introduction).toEqual([
      {
        type: "paragraph",
        children: [
          { type: "strong", children: [text("Bold")] },
          text(" & "),
          { type: "emphasis", children: [text("soft")] },
          text(" "),
          { type: "unconfirmed" },
          text(": "),
          { type: "code", text: "code" },
          text("."),
        ],
      },
    ]);
  });

  it("reads lists inside lists, tables and subsections", () => {
    const guide = compile("x", {
      coverage: "### Try it first\n\n- One\n  - Two\n\n| A | B |\n| - | - |\n| 1 | **2** |",
    });
    expect(guide.topics.find(({ slug }) => slug === "coverage")?.blocks).toEqual([
      { type: "subheading", id: "try-it-first", text: "Try it first" },
      {
        type: "list",
        isOrdered: false,
        items: [
          [
            { type: "paragraph", children: [text("One")] },
            { type: "list", isOrdered: false, items: [[{ type: "paragraph", children: [text("Two")] }]] },
          ],
        ],
      },
      {
        type: "table",
        header: [[text("A")], [text("B")]],
        rows: [[[text("1")], [{ type: "strong", children: [text("2")] }]]],
      },
    ]);
  });

  it("points links between sections to their pages", () => {
    const number = String(GUIDE_TOPICS.indexOf("coverage") + 1);
    const guide = compile(`See [this](#${number}-topic-coverage) and [that](#try-it-first).`, {
      coverage: "### Try it first\n\nText.",
    });
    expect(guide.introduction[0]).toMatchObject({
      children: [
        text("See "),
        { type: "link", href: "/docs/coverage" },
        text(" and "),
        { type: "link", href: "/docs/coverage#try-it-first" },
        text("."),
      ],
    });
  });

  it.each([
    ["a link that leads nowhere", "[x](#nowhere)"],
    ["a link to a file outside a note", "[x](adr/1.md)"],
    ["an unsafe address", "[x](javascript:alert)"],
    ["the unconfirmed mark inside other text", "**No cap [unconfirmed].**"],
    ["HTML", "a <b>b</b>"],
    ["an image", "![x](https://example.org/x.png)"],
    ["code blocks", "```\nx\n```"],
  ])("rejects %s", (_name, introduction) => {
    expect(() => compile(introduction)).toThrow();
  });

  it("rejects a section without an address", () => {
    expect(() => compileGuide(`# G\n\n${sections()}\n\n## 11. New\n\nText.`, LABEL)).toThrow(/GUIDE_TOPICS/);
  });
});

describe("checkSameStructure", () => {
  it("accepts translations and rejects a different structure", () => {
    const one = compile("x", { debts: "### A\n\n- x" });
    expect(() => {
      checkSameStructure(one, compile("y", { debts: "### B\n\n- y" }));
    }).not.toThrow();
    expect(() => {
      checkSameStructure(one, compile("x", { debts: "- x" }));
    }).toThrow(/debts/);
  });
});
