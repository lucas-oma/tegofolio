// SPDX-License-Identifier: AGPL-3.0-only

/**
 * One page per numbered section of the guide, in order. The addresses are the same in every language
 * (ADR-0036). A new section in the guide needs its address here.
 */
export const GUIDE_TOPICS = [
  "accounts",
  "investments",
  "net-worth",
  "planning",
  "coverage",
  "own-coverage",
  "failures",
  "debts",
  "alerts",
  "data",
  "glossary",
] as const;
export type GuideTopicSlug = (typeof GUIDE_TOPICS)[number];

export type GuideInline =
  | { readonly type: "text"; readonly text: string }
  | { readonly type: "strong" | "emphasis"; readonly children: readonly GuideInline[] }
  /** A path inside the app or a full address. */
  | { readonly type: "link"; readonly href: string; readonly children: readonly GuideInline[] }
  | { readonly type: "code"; readonly text: string }
  /** A legal figure or rule nobody has confirmed with an official source. */
  | { readonly type: "unconfirmed" };

export type GuideBlock =
  | { readonly type: "paragraph"; readonly children: readonly GuideInline[] }
  | { readonly type: "subheading"; readonly id: string; readonly text: string }
  | { readonly type: "list"; readonly isOrdered: boolean; readonly items: readonly (readonly GuideBlock[])[] }
  | {
      readonly type: "table";
      readonly header: readonly (readonly GuideInline[])[];
      readonly rows: readonly (readonly (readonly GuideInline[])[])[];
    };

export type GuideTopic = {
  readonly slug: GuideTopicSlug;
  readonly title: string;
  readonly blocks: readonly GuideBlock[];
};

export type Guide = {
  readonly title: string;
  readonly introduction: readonly GuideBlock[];
  readonly topics: readonly GuideTopic[];
};
