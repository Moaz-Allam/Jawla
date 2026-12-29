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
(date and time; sold out dates marked and closed), cancellation rules in plain words, CTA "Reserve Now" (primary) + "Compare" (secondary).

No seat counts anywhere a customer looks (cards, trip page, compare, hold refusals; owner 2026-12-10,
spec 0019): a date is open or "Sold out". No artificial urgency (rule 2).

Booking widget (spec 0013 round 4, AC-14 to AC-17): one `BookingWidget` per trip page, one Reserve
Now inside it, nothing else reserves. Phones: price block, then next date and "+ Compare", then chips,
all on the first screen at 375 × 812; the fixed bar's single button ("Check availability", then
"Continue") opens the bottom sheet with dates, travelers, total, and Reserve. From 1024px the same
widget sits inline in the sticky right card. Compare stays out of the booking path. Links that send
a tourist back to choose a date point at `/trips/<slug>#dates`, which opens the sheet.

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
booking management, and cancellation pages. Never shows agency contact details. Without
`NEXT_PUBLIC_SUPPORT_WHATSAPP` every support block is hidden: no "coming soon" text on any customer
page (spec 0013 round 4, AC-20). Once per section: the confirmed booking page carries it inside "What
happens next" and, while the booking can still be cancelled, beside the cancellation request (spec
0019).

## Customer pages look (spec 0013, owner 2026-11-30)

Overrides brief §27 to §29 and the "Character" line on motion for customer pages only (staff pages
follow the rules above unchanged). Taste reference: the Framer template "Travelio"; only its measured
values are used, never its photos, illustrations, copy, reviews, or figures (rule 2).

- **Surface:** every customer route lives in `src/app/[locale]/(public)/` and renders in
  `PublicSurface`; a new customer page goes there too. Tokens: `ui-tokens.md` → Public surface.
- **Headings:** `DisplayHeading` only, with at most one accent phrase (`before` / `accent` / `after`
  message keys, no HTML in messages). Page titles `section` size; heroes `display` size.
- **Labels:** `Eyebrow` pill above section headings, short and factual.
- **Cards:** `muted` ground, 30px, photo inset at 24px; no shadows. Tint tiles for facts.
- **Buttons:** pills, and every customer button is `primary` blue (owner 2026-12-05: no black or
  beige buttons; `dark` renders as primary); `light` (white, ink text) only on navy or ink bands;
  `ButtonArrow` as the round end on prominent links ("See all trips", WhatsApp). Secondary stays the
  navy outline.
- **Bands:** one navy band (support, only with a number) on home; the footer is ink. Home has no
  steps band or closing band (removed 2026-12-05).
- **Motion (light):** only the home hero heading reveals word by word; home and discovery sections
  fade up as they enter (`data-fade`, CSS scroll driven, shown as is where unsupported); cards lift
  2px and photos scale 1.03 on hover. Nothing else moves; nothing on trip, compare, checkout,
  return, or booking pages beyond hover and focus. Reduced motion: nothing moves, nothing hidden.
  No marquee, parallax, autoplay, or scroll jacking; no animation JavaScript.
- **Arabic:** Cairo display, Amiri accent upright, tracking 0, taller line heights; words split on
  spaces only.
- **Decorative photos:** only the owner's Sinai photos, through `brandPhotos` (`src/config/brand-photos.ts`);
  no template or stock photos (owner 2026-12-29). A destination or an agency without a photo shows a plain
  brand colour, never one of these; real photos always win.
- **Numbers:** counted from visible trips or platform settings, never typed in (rule 2). No ratings,
  reviews, testimonials, or team members until real ones exist.
- **New customer pages** (`/destinations`, `/about`, `/contact`) use `PageHero` + sections + `CtaBand`
  and appear in the header links (from 1280px), the footer Explore column, and the sitemap.
- **Three page templates (round 4, owner 2026-12-05: "consistent through all pages"):**
  - *Browse* (home aside): the compact `PageHero` (eyebrow, `display` h1, one line) under the overlay
    header, then the body in `BROWSE_BODY` with `SEARCH_PILL` where there is a search. About, contact,
    trips, destinations, a destination (its facts as one line), agencies, compare.
  - *Detail*: solid header, then a photo hero whose h1 is `section` size (`md` and `xl` steps): trip
    page and agency profile. Legal pages use the solid header with a `section` h1.
  - *Checkout*: `PublicHeader variant="checkout"` (logo and language only), `CheckoutSteps`, no
    footer navigation. Checkout, payment return, booking.
- **One header:** `PublicHeader` everywhere, same items in the same order, full width; overlay only
  over a full photo hero, where it sticks (solid) once the hero has scrolled away and only then shows
  its search. Elsewhere it is sticky from the start. Page links show from 1280px; below that the Menu
  (`SiteMenu`, back by the owner 2026-12-10) holds search and the same pages. The currency picker
  shows at every width, so nothing scrolls sideways; measure the header at 390px before adding to it.
- **Type scale:** only the tokens (`text-display*`, `text-section*`, `text-h3*`, `text-lead`,
  `text-body`, `text-small`, `text-mega*`) and `tracking-display` on customer pages; no raw
  `text-sm`/`text-xl`, pixel sizes, or custom tracking.
- **Filters:** list filters apply in place on change (`ApplyOnChange`); with JavaScript there is no
  Apply or Sort button. Destination chips on `/trips` filter in place (`?dest=`).
- **Nationality:** a "Most chosen" group first (`platform.commonNationalities`), then A to Z.
