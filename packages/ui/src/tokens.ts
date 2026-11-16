// SPDX-License-Identifier: AGPL-3.0-only
/*
 * Design tokens: the single source of truth for colors (docs/design-system.md). The CSS custom properties
 * in `styles/tokens.css` are generated from this file (`pnpm tokens:generate`), and every contrast pair
 * below is checked against WCAG 2.2 AA by a unit test.
 */

/** Color token names, without the `--` prefix. */
export const COLOR_TOKEN_NAMES = [
  "background",
  "foreground",
  "card",
  "surface",
  "muted",
  "muted-foreground",
  "subtle-foreground",
  "border",
  "input",
  "primary",
  "primary-foreground",
  "secondary",
  "accent",
  "brand",
  "brand-foreground",
  "brand-soft",
  "ring",
  "gain",
  "gain-foreground",
  "gain-soft",
  "loss",
  "loss-foreground",
  "loss-soft",
  "uncovered",
  "uncovered-foreground",
  "uncovered-soft",
  "neutral-data",
] as const;

/** One color token name. */
export type ColorTokenName = (typeof COLOR_TOKEN_NAMES)[number];

/** Hex colors for every token in one theme. */
export type ColorTheme = Readonly<Record<ColorTokenName, string>>;

/** Light theme (default). */
export const LIGHT_THEME: ColorTheme = {
  background: "#FAFAFA",
  foreground: "#373534",
  card: "#FFFFFF",
  surface: "#F5F2EE",
  muted: "#EBEBEB",
  "muted-foreground": "#5A5653",
  "subtle-foreground": "#726E6B",
  border: "#EBEBEB",
  input: "#F6ECE1",
  primary: "#373534",
  "primary-foreground": "#FAFAFA",
  secondary: "#F2E3D2",
  accent: "#EDEDED",
  brand: "#B9914A",
  "brand-foreground": "#876A34",
  "brand-soft": "#EFD3AC",
  ring: "#A17D3E",
  gain: "#3E8A4F",
  "gain-foreground": "#377A46",
  "gain-soft": "#E6F2E8",
  loss: "#C2453D",
  "loss-foreground": "#BA423B",
  "loss-soft": "#FBE9E7",
  uncovered: "#C18429",
  "uncovered-foreground": "#92651F",
  "uncovered-soft": "#FBF0DC",
  "neutral-data": "#726E6B",
};

/** Dark theme: near-black and neutral. */
export const DARK_THEME: ColorTheme = {
  background: "#0A0A0A",
  foreground: "#EDEDED",
  card: "#121212",
  surface: "#0F0F0F",
  muted: "#1F1F1F",
  "muted-foreground": "#B3B3B3",
  "subtle-foreground": "#808080",
  border: "#1F1F1F",
  input: "#1F1F1F",
  primary: "#EDEDED",
  "primary-foreground": "#171717",
  secondary: "#242424",
  accent: "#242424",
  brand: "#C9A160",
  "brand-foreground": "#C9A160",
  "brand-soft": "#2A2114",
  ring: "#C9A160",
  gain: "#6FBF7F",
  "gain-foreground": "#6FBF7F",
  "gain-soft": "#16301C",
  loss: "#E2746C",
  "loss-foreground": "#E2746C",
  "loss-soft": "#3A1714",
  uncovered: "#E0A54A",
  "uncovered-foreground": "#E0A54A",
  "uncovered-soft": "#33240C",
  "neutral-data": "#8A8A8A",
};

/** Category palette for charts and allocations, in order of use. */
export const CATEGORY_COLORS = [
  "#4F6D8F",
  "#C2A04E",
  "#9B8EC2",
  "#7FA287",
  "#C57B5C",
  "#4E8E8C",
  "#B5AFA8",
  "#8C5A7A",
] as const;

/** What a pair is used for, which decides its WCAG threshold. */
export type ContrastUse = "text" | "graphic";

/** A foreground/background combination the UI uses, with the minimum ratio it must meet. */
export type ContrastPair = {
  readonly foreground: ColorTokenName;
  readonly background: ColorTokenName;
  readonly use: ContrastUse;
};

const TEXT_BACKGROUNDS = ["background", "card", "surface"] as const satisfies readonly ColorTokenName[];

/** Every pair the design system allows (docs/design-system.md §2). Each must pass in both themes. */
export const CONTRAST_PAIRS: readonly ContrastPair[] = [
  ...TEXT_BACKGROUNDS.flatMap((background) =>
    (
      ["foreground", "muted-foreground", "subtle-foreground", "brand-foreground", "neutral-data"] as const
    ).map((foreground): ContrastPair => ({ foreground, background, use: "text" })),
  ),
  ...(["background", "card"] as const).flatMap((background) =>
    (["gain-foreground", "loss-foreground", "uncovered-foreground"] as const).map(
      (foreground): ContrastPair => ({ foreground, background, use: "text" }),
    ),
  ),
  { foreground: "gain-foreground", background: "gain-soft", use: "text" },
  { foreground: "loss-foreground", background: "loss-soft", use: "text" },
  { foreground: "uncovered-foreground", background: "uncovered-soft", use: "text" },
  { foreground: "muted-foreground", background: "muted", use: "text" },
  { foreground: "muted-foreground", background: "input", use: "text" },
  { foreground: "foreground", background: "input", use: "text" },
  { foreground: "foreground", background: "secondary", use: "text" },
  { foreground: "primary-foreground", background: "primary", use: "text" },
  ...(["background", "card", "surface"] as const).map((background): ContrastPair => ({
    foreground: "ring",
    background,
    use: "graphic",
  })),
  ...(["background", "card"] as const).flatMap((background) =>
    (["gain", "loss", "uncovered"] as const).map((foreground): ContrastPair => ({
      foreground,
      background,
      use: "graphic",
    })),
  ),
];
