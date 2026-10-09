# UI rules

*v1, 2026-09-26, distilled from brief §6, §9, §26–33. How tokens (`ui-tokens.md`) compose into
surfaces. Check `ui-registry.md` before building any component.*

## Character

Clean, modern, trustworthy, travel-oriented, lightweight, photography-first, easy to scan, mobile-first.
Trip photography carries the visual excitement; the interface stays neutral.

**Never:** large gradients, excessive animation, glassmorphism, over-decorated cards, Egyptian clichés,
pyramids as UI decoration, gold-heavy design, tourism-agency visual clutter.

## Mobile first

- Every public page is designed at 390px first and verified at 360 / 390 / 430px before desktop.
- The whole booking journey is completable one-handed: primary actions reachable at the bottom of the
  viewport, tap targets comfortably sized, no hover-only affordances.
- Speed beats fancy media.

## Bilingual and RTL

- Every public page ships in English and Arabic. Arabic uses `dir="rtl"`; layout mirrors.
- Logical Tailwind classes only (`ms-`/`me-`/`ps-`/`pe-`/`start-`/`end-`/`text-start`); physical
  ones (`ml-`, `mr-`, `left-`, `text-left`, ...) fail CI.
- Directional icons (arrows, chevrons, "next") flip in RTL; non-directional icons don't.
- Prices and dates via `Intl` for the active locale; EGP always labeled.
- Verify each UI slice at 390px in both locales. Arabic text runs longer or shorter; no fixed-width
  text containers.
- Brand name renders from config in the active locale.

## Buttons (brief §30)

| Kind | Style | Examples |
|---|---|---|
| Primary | `primary` background, white text | Reserve Now, Continue to Payment, Confirm |
| Secondary | `surface` background, `primary` border and text | Compare, View Agency |
| Destructive | `danger` (muted red) | Cancel booking |
| Accent (rare) | `accent` background, **`text` color label** (never white; see contrast table) | Limited highlighted actions only |

Every button has hover, focus-visible, disabled, and loading states.

## Color use

- `secondary` (teal) only for large text, icons, controls, and accents; not for body text or small
  links (fails AA at normal size).
- `sand` only in small decorative areas; never page background.
- Status colors: `success` for verified/paid/confirmed, `danger` for failed/cancelled/errors.

## Trip page (brief §6)

Layout reference: `docs/design/README.md` (owner's Klook screenshots; structure and component shapes
only, every value from `ui-tokens.md`). Later pages (home, listing, checkout) use the same folder.

Order of importance: title, destination, agency, price per person (EGP), duration, real photos → then
description, itinerary as a timeline, included, not included, extra costs split into **mandatory** vs
**optional** (mandatory never hidden), pickup (area, instructions, time; no agency phone), departures
with live seats, cancellation rules in plain words, CTA "Reserve Now" (primary) + "Compare" (secondary).

Low availability wording uses real numbers only ("Only 3 seats left"); no artificial urgency (rule 2).

## Comparison (brief §9, §32)

Max 3 trips. Desktop: side-by-side table. Mobile: horizontally swipeable cards/table; never shrink the
desktop table until unreadable. Factual fields only; never label a trip "best".

## Media (brief §33)

Responsive images, lazy loading, compressed modern formats, video as thumbnail until tapped, no
autoplay of large video on mobile.

## Errors (brief §37)

Plain, reassuring, actionable copy. Never show raw error codes.

## Support

"Contact Support" (WhatsApp, prefilled with booking reference where known) on trip page, confirmation,
booking management, and cancellation pages. Never shows agency contact details.
