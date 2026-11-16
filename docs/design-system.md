# Tego Design System

How Tego looks, moves, and speaks. Implement everything here as design tokens from the start, so every
screen inherits it. Components never hard-code colors, sizes, or fonts. They use the tokens.

---

## 1. Personality

**Quiet, warm, premium, trustworthy.** Tego should feel like a well-made private ledger, not a trading
app. That means generous whitespace, warm neutrals, a classic serif for statements, a clean sans-serif for
data, and color used sparingly, only when it means something.

- **Calm over exciting.** No neon, no decorative gradients, no gamification.
- **Warm over cold.** Neutrals lean slightly warm (charcoal, stone, sand), never blue-gray.
- **Editorial over dashboard.** Big, confident numbers, and short sentences that explain them.
- **Privacy is visible.** The hide-amounts toggle is always one click away.
- **Color is semantic.** A colored element always means one of these: gain or loss, covered or uncovered,
  or a category.

---

## 2. Color

Hex values are the source of truth. They're implemented as CSS custom properties in OKLCH (see §12).
Every text/background pair listed here meets **WCAG 2.2 AA**: 4.5:1 for text, 3:1 for focus rings and
meaningful graphics.

### 2.1 Light theme (default)

| Token                  | Hex     | Use                                                          |
| ---------------------- | ------- | ------------------------------------------------------------ |
| `--background`         | #FAFAFA | App and page background                                      |
| `--foreground`         | #373534 | Primary text (warm charcoal, never pure black)               |
| `--card`               | #FFFFFF | Cards, list rows, popovers                                   |
| `--surface`            | #F5F2EE | Large section containers ("trays") behind cards (warm stone) |
| `--muted`              | #EBEBEB | Subtle fills, segmented-control track                        |
| `--muted-foreground`   | #5A5653 | Secondary text, labels                                       |
| `--subtle-foreground`  | #726E6B | Tertiary text, table headers, de-emphasized decimals         |
| `--border`             | #EBEBEB | Hairlines, dividers                                          |
| `--input`              | #F6ECE1 | Input backgrounds (warm sand tint)                           |
| `--primary`            | #373534 | Primary buttons (charcoal)                                   |
| `--primary-foreground` | #FAFAFA | Text on primary                                              |
| `--secondary`          | #F2E3D2 | Secondary buttons, soft highlights (sand)                    |
| `--accent`             | #EDEDED | Hover and selected backgrounds                               |
| `--brand`              | #B9914A | Brass: logo and decorative accents only                      |
| `--brand-foreground`   | #876A34 | Brass as text (links, highlighted words)                     |
| `--brand-soft`         | #EFD3AC | Brass tint backgrounds (onboarding, empty states)            |
| `--ring`               | #A17D3E | Focus ring (brass, ≥ 3:1 on every light surface)             |

### 2.2 Dark theme

| Token                                       | Hex     |
| ------------------------------------------- | ------- |
| `--background`                              | #0A0A0A |
| `--foreground`                              | #EDEDED |
| `--card`                                    | #121212 |
| `--surface`                                 | #0F0F0F |
| `--muted`                                   | #1F1F1F |
| `--muted-foreground`                        | #B3B3B3 |
| `--subtle-foreground`                       | #808080 |
| `--border`                                  | #1F1F1F |
| `--input`                                   | #1F1F1F |
| `--primary`                                 | #EDEDED |
| `--primary-foreground`                      | #171717 |
| `--secondary` / `--accent`                  | #242424 |
| `--brand` / `--brand-foreground` / `--ring` | #C9A160 |
| `--brand-soft`                              | #2A2114 |

Dark mode is near-black and neutral. Its warmth comes only from a very faint brass glow (a radial
gradient at about 6% opacity) behind hero areas, never behind data.

### 2.3 Semantic colors (financial meaning)

These tones are muted and desaturated, never pure #00FF00 or #FF0000. Each meaning has three tokens:

- a **fill**, for bars, dots, chart lines, and the gauge;
- a **foreground**, for text and icons;
- a **soft** background, for badges.

The fills meet 3:1 as graphics on `--background` and `--card`, so data graphics (gauges, bars, charts)
always sit on a card, never directly on a `--surface` tray. The foregrounds meet 4.5:1 as text, on the
background, the card, and their own soft badge background.

| Meaning                                      | Token                           | Light       | Dark        |
| -------------------------------------------- | ------------------------------- | ----------- | ----------- |
| Gain, income                                 | `--gain` (fill)                 | #3E8A4F     | #6FBF7F     |
|                                              | `--gain-foreground` (text)      | #377A46     | #6FBF7F     |
|                                              | `--gain-soft` (badge bg)        | #E6F2E8     | #16301C     |
| Loss                                         | `--loss` (fill)                 | #C2453D     | #E2746C     |
|                                              | `--loss-foreground` (text)      | #BA423B     | #E2746C     |
|                                              | `--loss-soft` (badge bg)        | #FBE9E7     | #3A1714     |
| Not covered                                  | `--uncovered` (fill)            | #C18429     | #E0A54A     |
|                                              | `--uncovered-foreground` (text) | #92651F     | #E0A54A     |
|                                              | `--uncovered-soft` (badge bg)   | #FBF0DC     | #33240C     |
| Covered by deposit insurance                 | `--covered*`                    | = `--gain*` | = `--gain*` |
| Institution intervened, missed coupon, claim | `--at-risk*`                    | = `--loss*` | = `--loss*` |
| Unchanged, N/A                               | `--neutral-data`                | #726E6B     | #8A8A8A     |

Rules:

- **Uncovered is amber, not red.** Being over the cap is a risk to manage, not a failure. Red is reserved
  for real losses and failed institutions.
- **Color is never the only signal.** Always pair it with a sign (+/−), an icon, or a label.
- **Fill tokens are never used for text.** Text and icons use the `*-foreground` tokens.

### 2.4 Category palette (charts, allocations)

Muted, distinguishable, and warm-leaning. Use the colors in this order:

1. Slate blue `#4F6D8F`
2. Ochre `#C2A04E`
3. Lavender `#9B8EC2`
4. Sage `#7FA287`
5. Terracotta `#C57B5C`
6. Teal `#4E8E8C`
7. Stone `#B5AFA8`
8. Plum `#8C5A7A`

A category (asset class, institution, currency) keeps the **same color everywhere in the app**. Some
category colors are below 3:1 on light backgrounds, so a category color never carries meaning alone:

- Every chart or bar that uses them has a legend or direct labels.
- Adjacent segments are separated by a 2px gap in the background color.

### 2.5 Contrast rules of thumb

- `--subtle-foreground` is used only on `--background`, `--card`, or `--surface`. On `--muted`,
  `--input`, or `--secondary`, use `--muted-foreground` instead (including input placeholders).
- Any new color pair is checked for contrast before merging. The dev-only `/design` page shows the ratio
  of each pair.

---

## 3. Typography

### 3.1 Typefaces

- **Sans-serif (UI and data): Inter** (variable). Everything functional uses it: navigation, labels,
  tables, numbers, buttons, forms.
- **Serif (display and statements): Noto Serif Display** (variable), a high-contrast display serif. Use
  it for page titles, hero headlines, and the plain-language insight sentences inside the app ("Tenés
  ₲71.700.000 sin cobertura en Banco X."). Never use it for data tables or form labels, or below 20px.
- **Monospace: IBM Plex Mono**, only for code (self-host docs, API keys).
- **Self-host every font**, from npm packages (Fontsource). No external font CDN, and no download at build
  time.
- **Glyph coverage:** every typeface must render the currency signs of every enabled jurisdiction
  (₲, $, R$, €…) natively, with no fallback-font substitution. Load **all** subsets, not just `latin`: the
  guaraní sign ₲ lives in the `latin-ext` files. Before adopting a typeface, check its font files for the
  glyphs (ADR-0011); the `/design` page shows every sign in every font for a visual check.

### 3.2 Scale

| Role                           | Font  | Size / line-height (px) | Weight | Tracking                                  |
| ------------------------------ | ----- | ----------------------- | ------ | ----------------------------------------- |
| Hero headline (marketing)      | Serif | 60/60 (mobile 40/44)    | 700    | −1.5px                                    |
| Page title                     | Serif | 36/40                   | 700    | −0.5px                                    |
| Insight sentence               | Serif | 24/32                   | 500    | −0.25px                                   |
| Big balance (net worth, total) | Sans  | 40/44 (mobile 32)       | 400    | −0.5px                                    |
| Lead / subhead                 | Sans  | 20/30                   | 400    | 0, `--muted-foreground`                   |
| Section heading                | Sans  | 16/24                   | 600    | 0                                         |
| Body                           | Sans  | 16/24                   | 400    | 0                                         |
| Row title                      | Sans  | 15/22                   | 600    | 0                                         |
| Button                         | Sans  | 15/20                   | 600    | 0                                         |
| Secondary / meta               | Sans  | 13/18                   | 400    | 0, `--muted-foreground`                   |
| Table header / overline        | Sans  | 11/16                   | 500    | +0.06em, UPPERCASE, `--subtle-foreground` |

### 3.3 Numbers (critical for a finance app)

- **Tabular figures** wherever numbers align or update: `font-variant-numeric: tabular-nums`.
- **Big balances de-emphasize the minor part.** The integer part uses `--foreground` and the decimals use
  `--subtle-foreground` (e.g. `$668,933` + a lighter `.81`). Zero-decimal currencies (PYG) show the full
  integer, with no fake decimals.
- **Change indicators show the absolute and percent change together**, separated by a thin vertical
  divider: `+16,376.07 | +2.53%`. They're colored with `--gain-foreground` / `--loss-foreground` and
  followed by the period in muted text ("últimos 3 meses").
- **Percent pills in lists** are small, rounded-full badges on `--gain-soft` / `--loss-soft`.
- **Compact notation** (`₲71,7 M`, `$1.57M`) is allowed in charts and summary tiles, always with the
  full value in a tooltip.
- **Formatting is always locale-aware.** Spanish uses `.` for thousands and `,` for decimals.
  Grouping is **always on**, so `₲5.000` never renders as `₲5000` (some locales skip grouping for
  four-digit numbers by default). All money passes through one shared formatter.

---

## 4. Layout

- **App shell, desktop:** a slim left icon rail (~64px) with line icons and tooltips on hover. Settings,
  the privacy toggle, and the profile are pinned to the bottom of the rail. Main content is centered,
  with a max width of ~1200px.
- **App shell, mobile:** a floating, pill-shaped bottom tab bar with a blurred background and 4–5 icons.
- **Page structure:** title or insight at the top → big number + change → primary chart → segmented range
  selector → content sections (accounts, positions, coverage) as card lists.
- **Two columns on desktop** where useful (e.g. accounts | positions), one column on mobile.
- **Spacing** follows a 4px base grid. Common steps: 4, 8, 12, 16, 24, 32, 48, 64, 96. Sections get
  generous spacing: 32–48px in the app, 48–96px on marketing pages. Never cramped.
- **Marketing pages:** a centered hero with a short headline, a one-sentence subhead, and one primary CTA.
  Under the CTA, a small reassurance line ("Gratis · Sin cuenta · Código abierto"). Then a large product
  screenshot in a window or device frame.

---

## 5. Shape, depth, borders

- **Radius scale:**
  | Token  | Size | Used for                                          |
  | ------ | ---- | ------------------------------------------------- |
  | `sm`   | 6px  | inputs, small badges                              |
  | `md`   | 10px |                                                   |
  | `lg`   | 12px | cards, list rows                                  |
  | `xl`   | 16px | panels, dialogs                                   |
  | `2xl`  | 24px | trays, marketing cards                            |
  | `full` |      | buttons, pills, segmented controls, tags, avatars |
- **Buttons and toggles are pill-shaped.**
- **Depth is subtle:** cards get a hairline ring plus a soft shadow, not heavy borders.
  - Light:
    `box-shadow: 0 0 0 1px rgb(55 53 52 / 0.06), 0 1px 2px rgb(55 53 52 / 0.04), 0 8px 24px -12px rgb(55 53 52 / 0.08);`
  - Dark: the hairline uses `--border`, and the shadows are black (`rgb(0 0 0 / 0.4)`). Never derive dark
    shadows from the light foreground color, which would create a glow.
- **Layering ("card in a tray"), the signature look:** page `--background` → tray `--surface`
  (rounded-2xl, no shadow) → `--card` rows inside it.
- **Floating elements** (top nav on scroll, mobile tab bar, popovers) get a backdrop blur, a translucent
  background, and a soft shadow.
- **Dividers** are 1px `--border`. Use whitespace before boxes; don't box everything.

---

## 6. Components

- **Primary button:** charcoal (`--primary`) with light text, pill-shaped, 40–44px tall, weight 600,
  optional trailing icon, subtle shadow. On hover it gets slightly lighter.
- **Secondary button:** sand (`--secondary`) or outline (1px border), pill-shaped.
- **Ghost / icon button:** round, 36px visual size inside a 44px hit area, transparent, `--accent` on
  hover.
- **Segmented control / tabs:** a pill track in `--muted`. The selected item is a `--card` pill with a
  soft shadow and a bold label. Used for time ranges and view switches.
- **List row card:** a `--card` with radius `lg` and 16–20px padding.
  - Left: title (600) and meta (muted).
  - Right: amount (600, tabular) and change line.
  - Expandable rows get a trailing chevron.
  - Rows stack with 8px gaps inside a `--surface` tray.
- **Position row:** a 32px circular logo or monogram, name and quantity (muted) on the left; value,
  change, and percent pill on the right.
- **Badges / status pills:** small and rounded-full, on a soft tinted background, with a dot or icon plus
  a label ("Al día", "Cubierto", "Sin cobertura", "Intervenido", "Cupón vencido").
- **Inputs:** 40px tall, radius `md`, `--input` warm tint background, no heavy border, brass focus ring.
- **Tables:** borderless, with small uppercase headers, hairline row dividers, right-aligned tabular
  numbers, and a colored dot before category names.
- **Stacked allocation bar:** a single thin (6–8px) rounded bar split by category colors, with 2px gaps
  between segments. A legend table below lists category · % · value · change.
- **Insight card:**
  - A small status pill above ("En camino", "Atención").
  - A serif sentence with the key figure in its semantic `*-foreground` color.
  - Supporting numbers below in small sans.
- **Coverage gauge (Tego's signature component):** one horizontal bar per institution.
  - The covered part is `--covered` up to the cap marker. The uncovered part is `--uncovered` beyond it.
  - The cap is a thin vertical tick with a label ("Tope ₲228,3 M").
  - An insight sentence above summarizes the totals.
  - The amounts are also present as text, so the gauge is never the only source of the numbers.
- **Empty states:** `--brand-soft` background, a line illustration or icon, one sentence, and one action.
- **Privacy mode:** an eye / eye-off icon next to the main balance. When it's on:
  - every amount renders as `••••••` at the same tabular width;
  - charts keep their shape but hide axis values;
  - screen readers announce "hidden" instead of the amount.

---

## 7. Charts

- **Area / line charts:** a thin (1.5–2px) line in the series color, with a vertical gradient fill from
  ~20% opacity down to 0%. The main portfolio line is sage when the value rose over the period, brick when
  it fell, or neutral charcoal for a steadier look.
- **Minimal chrome:** no gridlines (at most one faint baseline), no heavy axes, small muted labels, and no
  legend for a single series. Use smooth monotone curves.
- **Tooltip:** a small card with the date in muted text, the value in tabular sans, and the change in its
  semantic color.
- **Range selector:** a segmented pill control, above or below the chart.
- **Bars:** rounded top corners (4px), category palette, generous spacing.
- **Maturity ladder and income calendar:** grouped bars by month, colored by currency or institution.
- **Animation:** gentle (200–300ms, ease-out), only on load and when the range changes.
- **Accessibility:** every chart has a text summary or an accessible data table as an alternative.

---

## 8. Iconography and imagery

- **Icons:** Lucide, 1.5px stroke, 16–20px in the UI, monochrome (`currentColor`). No filled or colorful
  icon sets.
- **Logo:** a simple geometric emblem in brass on a dark charcoal circle, with the wordmark "Tego" in the
  serif. The final logo is still to be designed; keep the slot and the colors.
- **Asset logos:** circular, 32px. The fallback is a monogram on a neutral or category-tinted circle.
- **Marketing imagery:** real product screenshots in clean window or phone frames, in light and dark
  variants. At most one tasteful still-life photo per page (warm, tactile objects: ivory, brass, wood,
  paper). No stock photos of people, no 3D coins, no rocket ships.
- **Decorative backgrounds:** at most soft, very low-opacity blurred shapes behind hero sections.

---

## 9. Motion

- **Subtle and quick:** 150–250ms, ease-out. On hover, a slight background shift, never a bounce.
- **Number changes:** a short count or fade transition.
- **Respect `prefers-reduced-motion`:** when it's set, every transition becomes instant.
- **No confetti** and no celebratory animations around money.

---

## 10. Voice and microcopy (Spanish first)

- **Short, declarative, calm.** Headlines end with a period. Use serif italics for emphasis:
  "Hacé crecer tu patrimonio. _Sabé qué está cubierto._"
- **Plain language over jargon.** Jargon appears only in tooltips and the glossary ("Tope de cobertura: el
  máximo que garantiza el fondo por persona y por entidad.").
- **Every technical term explains itself.** Wherever a term like XIRR, TWR, devengado, tope, CDA, cupón,
  base de cálculo or tipo de cambio de referencia appears, render it with the `GlossaryTerm` component:
  - a dotted underline marks it as explainable;
  - a short plain-language definition shows on hover, on keyboard focus, and on tap (mobile has no
    hover);
  - definitions live in the message catalog under `glossary.<termKey>`, so they're translated, and the
    same keys feed a glossary page.
- **Insights are sentences with one key number:** "Tenés ₲71,7 M sin cobertura en Banco X."
- **Reassuring, never alarmist,** even for bad news: state the fact, the number, and the next step.
- **Use the user's locale variant.** Voseo ("tenés", "sabé") is right for Paraguay and the Río de la
  Plata region. All copy lives in message catalogs, so other Spanish variants can be added later.
- **Show data and math, never advice.** Copy never tells users where to move money.

---

## 11. Accessibility

- **WCAG 2.2 AA:**
  - 4.5:1 for text;
  - 3:1 for large text (≥ 24px, or ≥ 18.66px bold), focus indicators, and meaningful graphics.
- **Focus rings are always visible:** `--ring`, 2px, offset 2px.
- **Color never carries meaning alone.** Use signs, icons, and labels.
- **Full keyboard navigation.** Accessible primitives (shadcn/ui on Radix) keep ARIA semantics right.
- **Touch targets are at least 44×44px** on mobile.
- **Amounts are announced fully** by screen readers (no compact notation in accessible names).

---

## 12. Implementation notes

- **Tokens live in `globals.css`** as CSS custom properties (`:root` and `.dark`), in OKLCH, converted
  from the hex values above. Tailwind v4 maps them through `@theme` (`bg-surface`, `text-gain-foreground`,
  `bg-uncovered`, etc.). Components contain no hex values.
- **shadcn/ui components are customized once** in `packages/ui` (radius, pill buttons, ring color, card
  shadow) and reused everywhere.
- **A dev-only `/design` route** renders every token, component, and contrast pair in light and dark,
  plus a glyph check for every enabled currency sign.
- **Theme:** follows the system preference by default; the user's toggle choice is persisted.
