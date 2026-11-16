# ADR-0011: Design tokens, theming and fonts

- **Status:** accepted
- **Date:** 2026-11-16

## Context

`docs/design-system.md` defines colors, type, shape, and components, and requires WCAG 2.2 AA contrast and
native rendering of every currency sign. Without automation, colors drift and contrast regressions go
unnoticed.

## Decision

- **One source of truth for colors:** `packages/ui/src/tokens.ts` (hex, light and dark).
  - `styles/tokens.css` is **generated** from it (`pnpm tokens:generate`), converting hex to OKLCH. A test
    fails if the CSS is stale, and another checks every OKLCH value converts back to the exact hex.
  - `CONTRAST_PAIRS` lists every foreground/background combination the UI may use. A test checks each
    pair against WCAG 2.2 AA (4.5:1 text, 3:1 graphics) **in both themes**. The `/design` page shows the
    same table. The test already caught one regression: brass text on the warm tray was 4.26:1, and was
    darkened to `#876A34`.
- **Tailwind v4, CSS-first:** `styles/theme.css` maps tokens to utilities (`bg-surface`,
  `text-uncovered-foreground`, `bg-covered`…) and sets radii, type scale, shadows, focus ring, and
  reduced-motion rules. Components never contain hex values.
- **Dark mode:** a `.dark` class set before first paint, following the system by default, with the user's
  choice remembered on the device. Dark shadows are black plus the border token, never a light glow.
- **Shared components** live in `@tego/ui`, built on Radix primitives for keyboard and screen-reader
  behavior: pill `Button`, `Card` inside `Tray`, `StatusPill` (label plus dot, never color alone), `Input`,
  `SegmentedControl`, `Tooltip`.
- **Fonts:** self-hosted from Fontsource npm packages (SIL Open Font License, distributed alongside the
  code, not merged into it). Every subset is loaded, so `latin-ext` provides ₲.
  - We checked the font files themselves, not just the declared ranges. **Playfair Display and JetBrains
    Mono have no ₲ glyph**, so they were replaced by **Noto Serif Display** and **IBM Plex Mono** (owner's
    choice). Inter has ₲.
  - In the browser, all three fonts report the ₲ glyph as available, and the `/design` page shows each
    currency sign in each font.
- **Privacy mode:** amounts are formatted on the server and rendered through `PrivateValue`, which shows a
  fixed-width mask and announces "Monto oculto" to screen readers when privacy is on. The setting is
  stored on the device only.

## Consequences

- Any color change goes through `tokens.ts` and is checked automatically for contrast in both themes.
- A new typeface or jurisdiction currency requires a glyph check before adoption.
- Generated `tokens.css` is excluded from formatting, so its freshness check is exact.

## Alternatives considered

- **Hand-written CSS variables.** It's easy to change one theme and forget the other, and there's no
  automatic contrast check.
- **Fonts from a hosted font service at build time.** Builds would need network access, and self-hosters
  would depend on an external service.
