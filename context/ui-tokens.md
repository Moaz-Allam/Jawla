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
- App icon: the navy mark on a `#e0e2de` rounded tile, rebuilt as geometry. Next metadata files
  `src/app/icon.svg` (tabs), `favicon.ico` (16, 32, 48), `apple-icon.png` (180, square; iOS rounds it).
- Logo navy is `#113b5c`, a hair darker than `primary` `#163b5c`; the static icons keep `#113b5c`, the
  inline wordmark follows `primary`.
