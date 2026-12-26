// SPDX-License-Identifier: AGPL-3.0-only
import { lexer, type Token, type Tokens } from "marked";

import { GUIDE_TOPICS, type Guide, type GuideBlock, type GuideInline, type GuideTopic } from "./guide-types";

/*
 * Turns the guide's Markdown into data the app shows with its own components (ADR-0036). It only accepts what
 * the app can show; anything else throws. It runs in `pnpm guide:compile`, never in the running app.
 */

/** Resolves a link inside the guide (`#section`) to its page. */
type ResolveAnchor = (anchor: string) => string | undefined;
type Context = { readonly unconfirmedLabel: string; readonly resolveAnchor: ResolveAnchor };

/** Compiles one language. `unconfirmedLabel` is how it writes the unconfirmed mark, e.g. `[unconfirmed]`. */
export function compileGuide(markdown: string, unconfirmedLabel: string): Guide {
  const tokens = lexer(markdown);
  const title = tokens.find(isHeadingOf(1));
  if (title === undefined) throw new Error("The guide has no title");
  const starts = tokens.flatMap((token, index) => (isHeadingOf(2)(token) ? [index] : []));
  if (starts.length !== GUIDE_TOPICS.length) {
    throw new Error(
      `The guide has ${String(starts.length)} sections and GUIDE_TOPICS ${String(GUIDE_TOPICS.length)}`,
    );
  }
  const sections = GUIDE_TOPICS.map((slug, index) => {
    const start = starts[index] ?? 0;
    const heading = tokens[start];
    if (heading === undefined || !isHeadingOf(2)(heading)) throw new Error("Unexpected section");
    return { slug, heading: heading.text, tokens: tokens.slice(start + 1, starts[index + 1]) };
  });

  const pageByAnchor = new Map(
    sections.flatMap(({ slug, heading, tokens: content }) => [
      [toAnchor(heading), `/docs/${slug}`] as const,
      ...content
        .filter(isHeadingOf(3))
        .map(({ text }) => [toAnchor(text), `/docs/${slug}#${toAnchor(text)}`] as const),
    ]),
  );
  const context: Context = { unconfirmedLabel, resolveAnchor: (anchor) => pageByAnchor.get(anchor) };
  return {
    title: title.text,
    introduction: toBlocks(
      tokens.slice(tokens.indexOf(title) + 1, starts[0]).filter((token) => !isContentsList(token)),
      context,
    ),
    topics: sections.map(({ slug, heading, tokens: content }): GuideTopic => {
      const name = /^\d+\. (.+)$/.exec(heading)?.[1];
      if (name === undefined) throw new Error(`Section without a number: ${heading}`);
      return { slug, title: name, blocks: toBlocks(content, context) };
    }),
  };
}

/** Throws unless both languages have the same sections, subsections, lists and tables. */
export function checkSameStructure(a: Guide, b: Guide): void {
  const describe = (blocks: readonly GuideBlock[]): string =>
    blocks
      .map((block) => {
        if (block.type === "list") return `list(${block.items.map(describe).join("|")})`;
        if (block.type === "table")
          return `table(${String(block.header.length)}x${String(block.rows.length)})`;
        return block.type;
      })
      .join(",");
  const parts = (guide: Guide) => [
    ["introduction", describe(guide.introduction)] as const,
    ...guide.topics.map(({ slug, blocks }) => [slug, describe(blocks)] as const),
  ];
  const others = new Map(parts(b));
  for (const [name, structure] of parts(a)) {
    if (others.get(name) !== structure) {
      throw new Error(
        `"${name}" has a different structure in each language:\n${structure}\n${others.get(name) ?? ""}`,
      );
    }
  }
}

const isHeadingOf =
  (depth: number) =>
  (token: Token): token is Tokens.Heading =>
    token.type === "heading" && "depth" in token && token.depth === depth;

/** A list where every item is only a link to a section: the app has its own menu. */
function isContentsList(token: Token): boolean {
  return isList(token) && token.items.every(({ text }) => /^\[[^\]]+\]\(#[^)]+\)$/.test(text.trim()));
}

const isList = (token: Token): token is Tokens.List => token.type === "list";
const isTable = (token: Token): token is Tokens.Table => token.type === "table";

function toBlocks(tokens: readonly Token[], context: Context): readonly GuideBlock[] {
  return tokens.flatMap((token): GuideBlock[] => {
    if (token.type === "space") return [];
    // A list item's own text comes as `text`; everywhere else it's a paragraph.
    if (token.type === "paragraph" || token.type === "text") {
      const children = toInlines(getChildren(token), context);
      return children.length === 0 ? [] : [{ type: "paragraph", children }];
    }
    if (isHeadingOf(3)(token)) return [{ type: "subheading", id: toAnchor(token.text), text: token.text }];
    if (isList(token)) {
      const items = token.items.map((item) => toBlocks(item.tokens, context));
      return [{ type: "list", isOrdered: token.ordered, items }];
    }
    if (isTable(token)) {
      const toCell = (cell: Tokens.TableCell) => toInlines(cell.tokens, context);
      return [
        { type: "table", header: token.header.map(toCell), rows: token.rows.map((row) => row.map(toCell)) },
      ];
    }
    throw new Error(`The guide can't use "${token.type}": ${token.raw}`);
  });
}

function getChildren(token: Token): readonly Token[] {
  const children = "tokens" in token ? token.tokens : undefined;
  if (children === undefined) throw new Error(`Unexpected "${token.type}": ${token.raw}`);
  return children;
}

function toInlines(tokens: readonly Token[], context: Context): readonly GuideInline[] {
  const inlines = tokens
    .filter((token) => !isRepositoryNote(token))
    .map((token): GuideInline => {
      if (token.type === "text" && getText(token).includes(context.unconfirmedLabel)) {
        throw new Error(`Write the mark apart, as **${context.unconfirmedLabel}**: ${token.raw}`);
      }
      switch (token.type) {
        case "text":
        case "escape":
          return { type: "text", text: getText(token) };
        case "codespan":
          return { type: "code", text: getText(token) };
        case "strong":
          return getText(token) === context.unconfirmedLabel
            ? { type: "unconfirmed" }
            : { type: "strong", children: toInlines(getChildren(token), context) };
        case "em":
          return { type: "emphasis", children: toInlines(getChildren(token), context) };
        case "link":
          return {
            type: "link",
            href: toHref(getHref(token), context.resolveAnchor),
            children: toInlines(getChildren(token), context),
          };
        default:
          throw new Error(`The guide can't use "${token.type}": ${token.raw}`);
      }
    });
  return tidyText(inlines);
}

function getText(token: Token): string {
  if ("text" in token && typeof token.text === "string") return token.text;
  throw new Error(`Unexpected "${token.type}": ${token.raw}`);
}

function getHref(token: Token): string {
  if ("href" in token && typeof token.href === "string") return token.href;
  throw new Error(`Link without an address: ${token.raw}`);
}

/** An emphasised note with links to files of the repository, for whoever reads the Markdown there. */
function isRepositoryNote(token: Token): boolean {
  return (
    token.type === "em" &&
    getChildren(token).some((child) => child.type === "link" && /^[\w/-]+(\.\w+)*\.md$/.test(getHref(child)))
  );
}

function toHref(href: string, resolveAnchor: ResolveAnchor): string {
  if (href.startsWith("https://")) return href;
  const page = href.startsWith("#") ? resolveAnchor(decodeURIComponent(href.slice(1))) : undefined;
  if (page === undefined) throw new Error(`The guide has a link that leads nowhere: ${href}`);
  return page;
}

/** Joins neighbouring texts, turns line breaks into spaces and trims both ends. */
function tidyText(inlines: readonly GuideInline[]): readonly GuideInline[] {
  const joined: GuideInline[] = [];
  for (const inline of inlines) {
    const last = joined.at(-1);
    if (inline.type === "text" && last?.type === "text") {
      joined[joined.length - 1] = { type: "text", text: last.text + inline.text };
    } else {
      joined.push(inline);
    }
  }
  return joined
    .map((inline, index): GuideInline => {
      if (inline.type !== "text") return inline;
      let text = inline.text.replace(/\s+/g, " ");
      if (index === 0) text = text.trimStart();
      if (index === joined.length - 1) text = text.trimEnd();
      return { type: "text", text };
    })
    .filter((inline) => inline.type !== "text" || inline.text !== "");
}

/** The id a heading gets where the Markdown is hosted, so its links work in both places. */
function toAnchor(heading: string): string {
  return heading
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, "")
    .trim()
    .replace(/\s/g, "-");
}
