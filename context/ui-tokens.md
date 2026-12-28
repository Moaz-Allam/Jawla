# UI tokens

*v1, 2026-09-26, from brief §27, §29. Raw values only; composition rules live in `ui-rules.md`. These
become CSS variables / Tailwind `@theme` tokens at position 00. No component hardcodes a value that has
a token.*

## Color

| Token | Hex | Role (brief §27) |
|---|---|---|
| `primary` | `#163B5C` | Deep Mediterranean Blue. Dominant brand: header, main buttons, nav emphasis, selected states, key headings, trust elements |
| `secondary` | `#2B8C87` | Modern Teal. Secondary controls, destination accents, hover, small highlights. Use sparingly |
| `accent` | `#E7A33E` | Warm Amber. Selective booking emphasis, attention indicators. Never every button |
| `sand` | `#E7D8BE` | Small decorative/warm areas. Never the page background |
| `bg` | `#FAF9F6` | Page background (warm off-white) |
| `surface` | `#FFFFFF` | Cards, forms, modals, comparison surfaces |
| `text` | `#20262D` | Body text (not pure black) |
| `text-muted` | `#68727D` | Metadata, labels, supporting text |
| `success` | `#2F7A58` | Verified provider, payment success, confirmed |
| `danger` | `#B84C4C` | Errors, failed payment, cancellation, destructive |

**Measured contrast (WCAG 2.x), 2026-09-26:**

| Pair | Ratio | Usable for |
|---|---|---|
| `primary` on `surface` / white text on `primary` | 11.58 | Any text |
| `text` on `bg` | 14.49 | Any text |
| `text-muted` on `bg` / `surface` | 4.65 / 4.89 | Normal text (AA) |
| `success` on `surface` / `bg` | 5.19 / 4.93 | Normal text (AA) |
| `danger` on `surface` / `bg` | 5.03 / 4.78 | Normal text (AA) |
| `secondary` on `surface` / `bg` | 4.04 / 3.83 | **Large text and UI components only**, not body text or small links |
| `accent` with white text | 2.16 | **Fails. Never white text on amber** |
| `text` on `accent` | 7.05 | Text on amber backgrounds |

## Typography

- Latin: **Inter**; fallback `system-ui, Arial, sans-serif`.
- Arabic: **Cairo** (owner, 2026-09-27); fallback `system-ui, sans-serif`. Inter has no Arabic glyphs,
  so Cairo applies under `lang="ar"` with the same size scale. Latin text inside Arabic pages stays Inter,
  and Arabic text on English pages (e.g. the language switch) falls back to Cairo.

| Token | Mobile | Desktop |
|---|---|---|
| `h1` | 30–34px | 40–48px |
| `h2` | 24–28px | 28–32px |
| `body` | 16px | 16px |
| `small` | 14px | 14px (minimum; no smaller text) |

## Breakpoints / test widths

Mobile first. Test at **360, 390, 430px**, then tablet and desktop (brief §31).

## Spacing, radius, shadow, motion

Set at position 00 in `src/app/globals.css` (`@theme`):

| Token | Value | Tailwind utility |
|---|---|---|
| Spacing | Tailwind default 4px scale | `p-4`, `gap-6`, ... |
| `--radius-control` | 8px | `rounded-control` (buttons, inputs) |
| `--radius-card` | 12px | `rounded-card` |
| `--shadow-card` | two soft 6%-ink layers | `shadow-card` |
| Transition | 150ms, `cubic-bezier(0.2, 0, 0, 1)` | default `transition-*` |
| `h1` | 32px mobile / 44px desktop | `text-h1 md:text-h1-lg` |
| `h2` | 26px mobile / 30px desktop | `text-h2 md:text-h2-lg` |
| `body` / `small` | 16px / 14px | `text-body` / `text-small` |

**Admin chart series** (admin dashboard plan, data viz reference palette, light surface; the order is
the colour vision safety, so never reorder or cycle): `chart-1` `#257de0` blue, `chart-2` `#f47230`
orange, `chart-3` `#00b894` aqua; gridline `chart-grid` `#e7e7e7`, axis `chart-axis` `#c2c2c2`.
Orange and aqua are under 3:1 on white, so every chart has a legend or direct labels and a table view.
Marks only: labels and values use `ink` and `ink-muted`.

**Color utilities:** `primary`, `secondary`, `accent`, `sand`, `bg`, `surface`, `ink` (= token `text`),
`ink-muted` (= `text-muted`), `success`, `danger` → e.g. `bg-primary`, `text-ink-muted`.
Motion stays minimal (brief §28: no excessive animation).

## Brand

Brand name **"Leal"** (owner 2026-10-10, domain `leal.world`; Arabic pages use the same Latin name), read
from one config module (`src/config/brand.ts`), never hardcoded in components.

**Logo** (owner's files, 2026-10-12; masters and sources in `docs/design/brand/`):

- Wordmark: `<Logo>` (`src/components/brand/logo.tsx`), traced from the owner's PNG to one SVG path in
  `currentColor`. Use it wherever the brand name used to stand as a heading or header link: `text-primary`
  on light surfaces, `text-surface` on the primary bar. Heights: `h-7` public header, `h-6` staff header,
  `h-5` admin bar, `h-4` beside small text, `h-8` to `h-10` on standalone pages. Never stretch, recolour
  beyond those two tokens, or mirror it in Arabic. In running text (titles, emails, sentences) the name stays
  text from `brand.ts`.
- App icon (owner, 2026-12-28; replaces the two arcs): the coral, `#f7f7f2` on a `primary` `#163b5c` tile, traced
  from the owner's file. Next metadata files `src/app/icon.svg` (tabs), `favicon.ico` (16, 32, 48),
  `apple-icon.png` (180, square; iOS rounds it). The ® of the owner's file is left out: it is a speck at these
  sizes. The path is in `src/components/brand/coral.ts`; the share image (`/share-image.png`, pages without a
  photo) draws it above the wordmark on the same navy. The wordmark did not change.

## Public surface (spec 0013, owner 2026-11-30)

Customer pages (everything under `src/app/[locale]/(public)/`, the not found page, and the admin trip
preview) render inside `PublicSurface` (`[data-surface="public"]`), which overrides the values above
and adds new ones. Staff, admin, and portal pages keep the values above. Measured from the reference
export (Framer template "Travelio"); the hybrid palette keeps Leal navy for buttons and the logo.

| Token | Customer value | Utility |
|---|---|---|
| `bg` / `surface` | `#FFFFFF` | `bg-bg`, `bg-surface` |
| `muted` (new) | `#F7F7F7` | `bg-muted`: cards, chips, inputs, panels |
| `ink` / `ink-muted` | `#1A1A17` / `#404040` | `text-ink`, `text-ink-muted` |
| `ink-faint` (new) | `#B4B4B4` | `text-ink-faint`: on `ink` only |
| `butter` / `peach` / `blush` / `sky` (new) | `#FFF6C7` / `#FFDFCD` / `#FEDBE5` / `#D2E6F6` | tiles, chips, badges, always with `ink` text |
| `primary`, `success`, `danger` | unchanged | |
| `secondary`, `accent`, `sand` | **not used on customer pages** | |
| `font-sans` (customer pages) | Stack Sans Headline 400 to 600 (Cairo in Arabic) | body, labels, pills (the reference's text presets) |
| `font-display` | Inter Display: Inter with the optical size axis, 600 (Cairo in Arabic) | headings, the numbers counter (700) |
| `font-accent` | Source Serif 4 italic 600 (Amiri upright in Arabic) | one accent phrase per heading via `DisplayHeading`; the numbers band figures |
| `text-display` / `-md` / `-xl` | 44 / 62 / 90px, line height 1.1 | page heroes |
| `text-section` / `-md` / `-xl` | 36 / 50 / 62px, line height 1.2 | section and page titles (the reference's heading preset) |
| `text-h3` / `-md`, `text-lead` | 22 / 26px, 18px | block titles, intros |
| `tracking-display` | -0.02em (0 in Arabic) | display and section headings |
| `rounded-control` | 100px (pill) | buttons, chips, pickers |
| `rounded-card` / `rounded-media` / `rounded-field` / `rounded-oval` | 30 / 24 / 20px / 50% | cards / photos in cards / inputs and notices / destination tiles |
| `shadow-card` | none | flat cards on `muted` |
| `shadow-float` (new) | `0 2px 4px rgb(5 8 12 / .1)` | search pill, buttons on photos |

**Measured contrast (WCAG 2.x), 2026-11-30:** `ink` on white 17.44, on `muted` 16.28; `ink-muted` on
white 10.37, on `muted` 9.68, on peach 8.24; white on `ink` 17.44, on `primary` 11.58; `ink-faint` on
`ink` 8.41; `ink` on butter / peach / blush / sky 16.00 / 13.86 / 13.69 / 13.61; `success` / `danger`
on `muted` 4.85 / 4.69. Never used: `#999999` (2.85) and `#0099FF` (3.00) from the reference. Hero
photos sit under a flat `ink/60` overlay (white text at 4.5:1 or more over any photo).
