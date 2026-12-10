# 0013. Customer pages redesign (Travelio taste)

**Date**: 2026-11-30
**Status**: In Progress

## Summary

The owner wants every customer page to share the look and feel of a reference site, the free Framer
template "Travelio" (`clear-noodles-928590.framer.app`, exported to the owner's Downloads). This spec
moves the public side of Leal to that visual language: a white canvas, near-black ink, a grotesk
display face with one italic serif accent word per heading, pill controls, 30px cards on a light grey,
pastel tint tiles, a dark band and dark footer, and light motion. Staff, admin, and agency portal
pages keep today's look. No data, route, or behaviour changes; no database change.

## Context

The brief §26 to §30 fixed a palette (navy, teal, amber, sand), Inter, and "minimal motion". The owner
decided on 2026-11-30 (this session) to override those for customer pages:

| Question | Owner's answer |
|---|---|
| Palette | **Hybrid**: Travelio neutrals and pastel tints; Leal navy `#163b5c` stays the main button and brand colour; teal and amber leave the customer pages |
| Motion | **Light**: heading word reveal and section fade in on home and discovery pages only; none on checkout, payment, booking; all off under reduced motion |
| Arabic type | **Cairo + Amiri**: Cairo for headings and body, Amiri for the serif accent words |
| Order | Spec now, build now, on its own branch and PR before position 13 |

How the reference was read (the "taste" workflows): the measuring pipeline of
`senlindesign/taste-skill` (values from the exported CSS, not guessed from screenshots), the guardrails
of Anthropic's `frontend-design` skill (plan colours and type first, critique with screenshots, reduced
motion and focus as the quality floor), and the build checklist of `Leonxlnx/taste-skill` (44px
targets, one column at 390px, one button pair, one card style, no invented reviews or figures). None
was installed: the first needs an unpinned Playwright MCP, the third registers a Stop hook and runs
scripts. Where the reference and those sheets disagree (one serif accent word per heading, section
fade ins), the owner's choice of the reference wins.

**What is taken from the export**: measured values only (below), re-expressed as Tailwind `@theme`
tokens. **What is not taken**: the Framer runtime and markup, its photos, videos, illustrated stamps
and stickers, its copy, its testimonials, figures ("15+ years", "98%"), newsletter, Instagram and blog
sections. Rule 2 forbids invented reviews and figures; brief §28 still bans decorative clutter; trip
photography stays real and carries the excitement.

### Measured from the export (`index.html` CSS)

| Property | Values found (count) | Used as |
|---|---|---|
| Ink | `rgb(26,26,23)` (277) | `ink` `#1a1a17` |
| Secondary text | `rgb(64,64,64)` (140) | `ink-muted` `#404040` |
| Card ground | `rgb(247,247,247)` (23) | `muted` `#f7f7f7` |
| Tints | `#fff6c7`, `#ffdfcd`, `rgb(254,219,229)`, `rgb(210,230,246)` | `butter`, `peach`, `blush`, `sky` |
| Faint text | `rgb(153,153,153)`, `#b4b4b4` | `#b4b4b4` only on ink (8.41); `#999` fails AA, never used |
| Display face | Stack Sans Headline, weight 600 (67) | `font-display` |
| Accent face | Source Serif 4 italic (20) | `font-accent` |
| Body face | Inter / Inter Display 400 to 600 | `font-sans` (unchanged) |
| Display sizes | 90, 62, 60, 50, 46, 36px | display and section heading scales |
| Text sizes | 26, 22, 20, 18, 16, 14px (12 and 13 too) | h3, lead, body, small; 14px stays the floor |
| Tracking | −1.8px at 90px, −1.2px at 60px (−0.02em) | `-0.02em` on display and section headings |
| Line height | 1.2em (93), 1em, 1.1em, 1.3em, 1.4em | 1.1 display, 1.2 headings, 1.5 body |
| Radius | 30px (37), 100px pills (38), 50% (65), 24, 20, 10px | card 30, media 24, field 20, pill 100, circle |
| Gaps | 10 (121), 20, 30, 50, 100px | Tailwind 2.5, 5, 7.5, 12.5, 25 |
| Breakpoints | 810px and 1200px | `md` (768) and `xl` (1280) are close enough; no custom breakpoints |
| Shadow | almost none; one `rgba(5,8,12,.1) 0 2px 4px` on floating pills | `shadow-float` for the search pill and sticky bars only |

## Requirements

**User stories**:
- As a tourist, I want Leal's pages to feel like a crafted travel brand, so I trust it with a booking.
- As the owner, I want every customer page to look like one site, without touching staff tools.

**Acceptance criteria**:

- **AC-1 Scope**: every customer page renders inside one public surface: home, `/trips`, trip pages,
  destination pages, `/agencies`, agency pages, `/compare`, checkout, payment return, booking pages,
  terms, privacy, and the not found page, in English and Arabic. Staff, admin, and portal pages render
  exactly as before (same tokens, same fonts, no new font downloads). The admin trip preview uses the
  public surface so it still previews the real page.
- **AC-2 Tokens**: all new values live in `src/app/globals.css` as tokens (table in Feature design),
  scoped to the public surface by overriding the existing variables (`--color-bg`, `--color-ink`,
  `--radius-card` ...) plus new ones (`--color-muted`, tints, `--font-display`, `--font-accent`,
  `--text-display*`, `--text-section*`, `--radius-pill`, `--radius-media`, `--radius-field`). No
  component on a customer page uses raw hex or px. `context/ui-tokens.md` and `ui-rules.md` get a
  "Public surface (spec 0013)" section with the measured contrast table.
- **AC-3 Type**: section and page headings use the display face (Stack Sans Headline 600, −0.02em);
  a heading may set at most one word or short phrase in the accent face (Source Serif 4 italic in
  English, Amiri in Arabic), marked up through one component, never by hand. Body stays Inter / Cairo,
  minimum 14px. The new fonts load only on the public surface (`next/font/google`, already a
  dependency; no new package).
- **AC-4 Colour**: page ground white, cards `muted`, text `ink` / `ink-muted`; primary buttons stay
  `primary` with white text; the secondary button stays the navy outline, now a pill (amended during the build: navy keeps the hybrid palette coherent); a `light` variant serves dark bands; tints only for tiles, chips,
  and badges, always with `ink` text. No teal, amber, or sand on the customer pages. Every text pair
  used meets WCAG AA (table in Feature design); `success` and `danger` keep their meaning.
- **AC-5 Shapes**: buttons, chips, the search field, and the currency and language pickers are pills
  (100px); cards 30px on `muted` with images 24px inside; text inputs 20px; avatars and icon buttons
  circles. Tap targets at least 44px. The "round dark arrow" button end from the reference is one
  variant of `Button`, not a new button component.
- **AC-6 Layout**: home follows this order (each mapped to an existing section, no new data):
  full bleed hero with eyebrow pill, display heading, lead, and the search pill (`HomeHero`);
  destinations as tall rounded tiles (`DestinationTiles`); featured trips as cards (`FeaturedTrips`);
  "How booking works" as a dark ink band with 01 to 04 (`HowBookingWorks`, a real sequence); facts and
  partner agencies on tint tiles (`TrustSection`); the WhatsApp band (`SupportBand`); the dark footer
  (`PublicFooter`). Listing, destination, agency, trip, compare, checkout, return, booking, and legal
  pages take the same header, footer, type, cards, pills, and spacing (section padding 64px phone /
  100px desktop, content width 75rem). The trip page keeps its information order (ui-rules "Trip
  page") and its phone bottom bar.
- **AC-7 Motion**: on home, listing, destination, and agency pages only: display headings reveal word
  by word once on load (each word rises and fades in, 40ms apart, 500ms, `ease-standard`), and
  sections fade up 16px once as they enter (CSS scroll driven animation where supported, otherwise
  shown as is). Cards lift 2px and their photo scales to 1.03 on hover; buttons shift their arrow on
  hover. Nothing animates on trip, compare, checkout, return, or booking pages beyond hover and focus
  transitions. Under `prefers-reduced-motion: reduce` nothing moves and nothing is ever hidden. No
  marquee, parallax, carousel autoplay, or scroll jacking. No animation adds client JavaScript.
- **AC-8 Bilingual**: every page passes `lint:rtl`; Arabic mirrors (start and end only); the word
  reveal splits on words in both languages (never letters, which breaks Arabic joining); headings with
  an accent word read as one sentence to screen readers.
- **AC-9 Nothing changes underneath**: no route, server action, data read, analytics event, price,
  seat, hold, or payment code changes. Every existing unit, pgTAP, and e2e test passes; e2e selectors
  that relied on removed classes are updated to roles and text, never weakened.
- **AC-10 Checked by eye**: screenshots of each customer page at 390px (EN and AR) and 1440px (EN),
  plus home at 360 and 430px, attached to the PR; the critique pass (frontend-design step 4) is
  recorded in the PR text.

## Options considered

### Option 1: Scoped public surface (route group + CSS variable overrides)
- **Description**: move customer routes into `src/app/[locale]/(public)/` (no URL changes). Its layout
  loads the display and accent fonts and wraps pages in `<div data-surface="public">`. The public
  token values override the shared variables under `[data-surface="public"]`, so shared components
  (`Button`, `Field`, `Notice`, `StatusBadge`) restyle on customer pages and stay as they are on staff
  pages.
- **Pros**: one switch covers every page; staff untouched by construction; shared components stay
  single; fonts never reach staff pages.
- **Cons**: one large file move (git keeps history); a few tokens mean different things per surface.
- **Effort**: medium

### Option 2: Replace the global tokens
- **Description**: change `@theme` for everyone.
- **Pros**: smallest diff.
- **Cons**: restyles admin and portal against the owner's "customer pages only".
- **Effort**: low

### Option 3: Separate public components
- **Description**: new `PublicButton`, `PublicField` ... next to the current ones.
- **Pros**: no shared token meaning shifts.
- **Cons**: near duplicates (a ui-registry bug by our own rule), two places to fix every state.
- **Effort**: high

## Decision

Option 1.

## Rationale

It is the only option that keeps staff pages identical without duplicating components. Tailwind v4
utilities read CSS variables at runtime, so a scoped override is enough; the route group changes no
URL and the public pages have no relative imports to break.

## Feature design

**Data model sketch**: none. **API surface**: none.

**Tokens (public surface)**:

| Token | Value | Notes |
|---|---|---|
| `--color-bg` | `#ffffff` | page ground |
| `--color-surface` | `#ffffff` | forms, dialogs |
| `--color-muted` (new) | `#f7f7f7` | cards, inputs, chips |
| `--color-ink` | `#1a1a17` | text, dark band, footer |
| `--color-ink-muted` | `#404040` | secondary text |
| `--color-ink-faint` (new) | `#b4b4b4` | text on ink only |
| `--color-primary` | `#163b5c` | unchanged: buttons, logo |
| `--color-butter` / `peach` / `blush` / `sky` (new) | `#fff6c7` / `#ffdfcd` / `#fedbe5` / `#d2e6f6` | tiles, chips, badges |
| `--font-display` (new) | Stack Sans Headline → Cairo (ar) | 600 |
| `--font-accent` (new) | Source Serif 4 italic → Amiri (ar) | 400 |
| `--text-display` / `-md` / `-xl` | 2.75rem / 3.875rem / 5.625rem | line height 1.1, −0.02em |
| `--text-section` / `-md` / `-xl` | 2.25rem / 3.125rem / 3.75rem | line height 1.15, −0.02em |
| `--text-h3` | 1.375rem (1.625rem md) | card and block titles |
| `--text-lead` | 1.125rem | hero and section intros |
| `--radius-card` | 1.875rem (30px) | cards |
| `--radius-media` (new) | 1.5rem (24px) | images in cards, galleries |
| `--radius-field` (new) | 1.25rem (20px) | inputs, textareas |
| `--radius-control` | 100px | buttons, chips (pill) |
| `--shadow-card` | `none` | flat cards on `muted` |
| `--shadow-float` (new) | `0 2px 4px rgb(5 8 12 / 0.1)` | search pill, sticky bars |

**Measured contrast (WCAG 2.x), 2026-11-30**:

| Pair | Ratio | Use |
|---|---|---|
| `ink` on white / on `muted` | 17.44 / 16.28 | any text |
| `ink-muted` on white / on `muted` | 10.37 / 9.68 | any text |
| white on `ink` / white on `primary` | 17.44 / 11.58 | any text |
| `ink-faint` on `ink` | 8.41 | footer and band secondary text |
| `ink` on butter / peach / blush / sky | 16.00 / 13.86 / 13.69 / 13.61 | any text |
| `success` / `danger` on `muted` | 4.85 / 4.69 | normal text (AA) |
| `#999999` on white / `#0099ff` on white | 2.85 / 3.00 | **never used** |

**Components changed** (no new component unless listed): `Button` (pill, `arrow` end variant),
`Field` (radius-field, muted ground), `Notice`, `StatusBadge` (pill, tints); `PublicHeader`
(transparent over the home hero, white elsewhere; logo, search pill, Agencies, currency and language
pills); `PublicFooter` (ink ground, columns, legal links); the six home sections; `TripCard`,
`TripGrid`, `ListingView`, `ListingPagination`; `AgencyCard`, `AgencyLogo`; `TripPageView`,
`MediaGallery`, `DeparturePicker`, `Itinerary`, `SectionTabs`; `CompareTable`, `CompareBar`,
`CompareToggle`; `CheckoutHold`, `OrderSummary*`, `PaymentReturn`, the booking page; `LegalDocument`.
**New**: `DisplayHeading` (`src/components/public/display-heading.tsx`: level, size `display` or
`section`, optional `accent` text and `reveal` flag; renders words as spans with `--i` for the delay,
the accent in `font-accent`, and an `aria-label` with the full sentence) and `Eyebrow` (small pill
label). Both go into `ui-registry.md`.

**Copy**: headings that gain an accent word get new `messages/{en,ar}.json` keys split into `lead`
and `accent` parts (no HTML in messages, rule 11). Wording stays factual; the owner approves new
heading wording in the PR.

**Key invariants**: rules 1, 2, 3, 8, 9, 11 untouched (no logic changes); rule 2 also means no
invented testimonials, figures, or urgency in the new look.

**Security model**: no change. Fonts are self hosted by `next/font` at build time (no runtime call to
Google). No new script, dependency, or third party asset.

**Configuration required**: none.

**Critical test scenarios**:
- All existing e2e journeys pass at 390px EN and AR, verifies **AC-9**.
- A staff page (login, admin trips) renders without the public fonts in its network requests, and a
  customer page with them, verifies **AC-1**, **AC-3**.
- Reduced motion: e2e with `reducedMotion: "reduce"` finds every heading word visible on load,
  verifies **AC-7**.
- `DisplayHeading` unit test: accent split, `aria-label`, Arabic word split, verifies **AC-3**, **AC-8**.
- `lint:rtl`, typecheck, lint, format pass, verifies **AC-8**.

## Build plan

1. Surface: create `(public)` route group (move routes with `git mv`), its layout with the display and
   accent fonts and `data-surface="public"`; public token block in `globals.css`; admin preview wraps
   in the surface; verify staff pages unchanged, satisfies **AC-1**, **AC-2**.
2. Primitives: `DisplayHeading`, `Eyebrow`, `Button` pill and arrow variant, `Field`, `Notice`,
   `StatusBadge`; motion CSS with the reduced motion branch; unit tests, satisfies **AC-3**, **AC-5**,
   **AC-7**.
3. Frame: `PublicHeader`, `PublicFooter`, satisfies **AC-6**.
4. Home: the six sections and their copy keys, satisfies **AC-6**, **AC-7**.
5. Discovery: listing, destination, agencies, agency pages, `TripCard`, `AgencyCard`, satisfies
   **AC-6**.
6. Trip page and compare, satisfies **AC-6**.
7. Checkout, payment return, booking, legal, not found (no motion), satisfies **AC-6**, **AC-7**.
8. Docs and checks: ui-tokens, ui-rules, ui-registry; e2e selector updates; screenshots and critique,
   satisfies **AC-2**, **AC-9**, **AC-10**.

## Consequences

**Positive**: one coherent, warmer customer look; staff tools untouched; the token system still holds.

**Negative / trade-offs**: two surfaces mean two token meanings to keep in mind; three more font
families on customer pages (Stack Sans Headline ~1 file, Source Serif 4 italic, Amiri), about
100 to 150 KB with `display: swap`; the brief's §27 to §29 no longer describe the customer pages
(recorded as an owner decision in the progress tracker).

**Risks**: e2e selectors tied to classes; Arabic heading lengths in the large display size (checked at
360px); hero text contrast over photos (the existing flat overlay stays, checked per screenshot).

## Round 2: every reference section (owner, 2026-11-30)

The owner asked for every section of every reference page, adapted to Leal. Decided in chat:

| Question | Owner's answer |
|---|---|
| New pages | **Destinations index** (`/destinations`), **About** (`/about`), **Contact** (`/contact`, no form). Not built: Blog (needs storage and an editor), Categories (needs a trip field), Traveler Stories (no real reviews) |
| Images | Same layouts, live counts instead of the reference's figures, and **the reference's photos kept for now** as stand-ins in decorative slots |
| "Top destinations" carousel | Used for **agencies** (verified first, then by trips; nothing called "top rated", rule 2) |

**Reference section → Leal section**:

| Reference | Leal |
|---|---|
| Hero with search | `HomeHero` (admin hero photo, else stand-in) |
| Tour categories ovals | `DestinationTiles` (destination photo, else stand-in) |
| "Our promise" with stickers | `PromiseSection`: four tilted tint tiles, facts true today |
| Featured tours | `FeaturedTrips` |
| "Ready to plan? Send us a message" | `SupportBand` with the fan of three photos |
| Country marquee | `DestinationStrip`: static tilted ink strip of destination links (no motion) |
| Top destinations carousel | `AgencySpotlightSection` + `Carousel` |
| How we plan (photo + dark steps) | `HowBookingWorks` with the photo panel |
| Journey in numbers | `NumbersBand`: live counts (trips, agencies, destinations, free cancellation hours), map, avatars, photo strip |
| Testimonials, blog, newsletter | Not built (no reviews, no blog, newsletter not chosen) |
| "Whole world is waiting" | `ExploreCta` (`CtaBand`) |
| Footer columns | `PublicFooter`: Destinations, Explore (incl. new pages), Legal, Contact |
| Header Menu + "Plan a Trip" | `PublicHeader`: Menu (`details` panel with every page) + peach "Find a trip" pill |
| Tours page | `/trips`: `PageHero`, the list, "Can't find what you're looking for?" `CtaBand` |
| Tour detail "You might also love" | `RelatedTrips` (same destination) + footer on the trip page |
| Location detail facts | Destination page facts row (trips, agencies, EGP, Egypt time) |
| Locations page | `/destinations`: hero, cards, live counts, "explore by trip length" (real filters), `CtaBand` |
| About page | `/about`: hero, who we are, values, numbers, agencies, CTA. No founding story, ratings, team, or quote |
| Contact page | `/contact`: hero, WhatsApp / where / already booked, FAQ from platform settings. No form |

**Type correction (round 2)**: the export's text presets show the reference sets headings in Inter
Display 600 (90/60/44px hero, 62/50/36px sections, -0.02em), accents in Source Serif 4 italic 600, and
body text in Stack Sans Headline 400 (20/18/16px). Customer pages now use exactly that (round 1 had
put headings in Stack Sans). The numbers band and the destinations slider were rebuilt from the
export's CSS values (paddings, sizes, rotations, offsets, the photo row's perspective).

**Stand-in photos**: 28 files from the reference export in `public/design/framer/`, listed in
`src/config/stand-in-media.ts`. They fill decorative slots only, never stand for a trip, agency, or
traveller, and no text claims who the faces are. Real photos win wherever Leal has one. **Launch
blocker (G3): replace them with Leal's own photos, and confirm the template license meanwhile.**

**Added acceptance criteria**:

- **AC-11**: `/destinations`, `/about`, `/contact` render in both languages at 390px with their h1 and
  no sideways scroll, are in the sitemap, and are reachable from the header Menu and the footer.
- **AC-12**: every figure on customer pages is counted from visible trips or platform settings; no
  invented counts, ratings, reviews, or team members (rule 2).
- **AC-13**: stand-in photos live only in `public/design/framer/` through `standIn`, and are listed in
  the launch checklist for replacement.

## Round 3: exact match of the reference (owner, 2026-12-01)

The owner said the first two rounds still looked "very different" and asked for the same styling,
fonts, and alignment, mapped to Leal's content and images, for every landing section, the other
pages, and the agency profile. Method: read each section's real CSS from the export (home) or from
the live page's computed styles (inner pages, footer, which the export lacks) and rebuild to those
values instead of approximating.

| Reference | Leal |
|---|---|
| Hero (150vh ink, clouds, 560px search pill) | `HomeHero` |
| Categories slideshow | `DestinationTiles` + `OvalSlider` |
| Promise with four blob stickers | `PromiseSection` |
| Featured Tours + sky "Ready to plan" card | `FeaturedTrips` + `SupportBand` (blush on the trips list) |
| Tilted country band over the peach "Top destinations" carousel | `DestinationStrip` over `AgencySpotlightSection` (agencies, owner's choice) |
| How we plan (ink panel, photo, step tabs) | `HowBookingWorks` + `StepTabs` |
| Stats band | `NumbersBand` |
| "The whole world is waiting" | `ExploreCta` |
| Footer | `PublicFooter` (the reference's newsletter heading leads to the trips) |
| Tours page (hero, filter label and chips, 3 column grid, pink card) | `/trips` |
| Tour detail (photo box, sections beside a sticky ink-topped price card) | trip page |
| Location detail (photo + ink panel with key facts) | destination page and agency profile via `DetailHero` |
| Locations, About, Contact | `/destinations`, `/about`, `/contact` with the reference's inner hero (`PageHero`) |

Reference fonts only: Inter Display (headings), Source Serif 4 italic (accents), Stack Sans Headline
(text). Hero overlays are darker than the reference's near clear one so white text stays AA over any
photo; that is the one deliberate departure.

## Round 4: Travelio look, marketplace flow (owner, 2026-12-05)

### Summary

Round 3 copied the reference's layouts as well as its look. A friend of the owner found reserving a
trip confusing, and the UX audit (`docs/research/2026-12-05-customer-ux-audit.md`, findings F1 to
F20) traced it to that: the trip page's sticky "Reserve Now" never reserved, booking controls were
split in three places, and the home page took four phone screens to show a trip. Round 4 keeps every
round 3 token, font, pill, and card, and replaces the layouts with the pattern tour marketplaces share:
one booking widget (a bottom sheet on phones, the sticky card on desktop), short browse pages, and in
place filters. No database change, no new route, no server action change.

### Context

The reference is a brand template for one travel agency: a long storytelling scroll with decorative
stickers. Leal is a marketplace, so its pages must get a tourist from search to a held seat in as few
screens as possible. The audit walked the booking path at 375px and 1280px and found:

- `trip-page-view.tsx` rendered every "Reserve Now" outside the picker as `<a href="#dates">`, a
  leftover from before checkout opened (slice 04). Up to three Reserve buttons showed at once.
- The trip page's photo box filled the first screen; price and dates started 1.5 phone screens down.
- The home page was 10,772px tall on a phone, with the first trip at 3,194px.
- Checkout errors came only from the server action and stayed red after the tourist fixed the field.
- Every support block said "WhatsApp support coming soon" because no number is set.
- About 170 one off style values and 6 header variants made pages drift apart.

Constraints: rules 1, 2, 3, 8, 9, 11 unchanged; brief §5 keeps filters to destination, price,
duration; brief §14 keeps nationality; the owner approves new wording in the PR.

### Owner decisions (2026-12-05)

| Question | Owner's answer |
|---|---|
| Direction | **Travelio look, marketplace flow**: keep round 3's tokens and components, change layouts and the booking flow |
| Where it lives | Round 4 of this spec, same branch and PR |
| Home sections removed | Promise stickers (`PromiseSection`), numbers band (`NumbersBand`), tilted destination strip (`DestinationStrip`). The "All of Egypt" CTA stays |
| Home order | Hero with search, featured trips, destinations, one "How booking works", agencies, support band, "All of Egypt" CTA, footer |
| Support without a WhatsApp number | **Hidden** until `NEXT_PUBLIC_SUPPORT_WHATSAPP` is set (replaces spec 0010's "coming soon" line) |
| Nationality | A "Most chosen" group above the full A to Z list (native select) |
| Phone booking | **Bottom sheet**: the sticky bar opens a sheet with dates, travelers, total, and one Reserve button |
| Trip hero | **Compact**: price, next date, and the main button on the first screen |
| List filters | **In place**: chips filter the list, filters apply on change, result count shown. No date filter (brief §5) |

### Options considered (round 4)

**Phone booking.** (1) Bottom sheet: one widget, the page stays readable, the pattern of Klook and
GetYourGuide; con: a dialog to build and test, and the Android back button leaves the page rather than
closing the sheet. (2) Picker moved under the price with a smart sticky button: least new code; con: a
long control block early on the page and the sticky button still means two different things.
(3) A separate booking page: clean focus; con: a new route (against AC-9) and one more page load.
Chosen: (1), the owner's pick and the only one where the phone has exactly one Reserve button.

**Trip widget placement on desktop.** (1) The picker inside the sticky right card (chosen): the
industry pattern, and the card finally does what its button says. (2) Keep the picker in the content
column and make the card's button scroll to it: smaller diff; con: that is F3, the problem itself.

**Clearing checkout errors.** (1) Clear a field's server error as soon as the tourist edits that field
(chosen): small, keeps the server as the only judge. (2) Full client validation on blur mirroring the
zod schemas: earlier feedback; con: two copies of every rule to keep in step. Runner up kept for later.

### Requirements (round 4)

**User stories**:
- As a tourist on my phone, I want one obvious button that takes me from a trip to a held seat.
- As a tourist, I want to see the trip's price and next date without scrolling.
- As a tourist, I want filters to narrow the list I am looking at, not send me to another page.
- As the owner, I want every customer page to feel like one product.

**Acceptance criteria** (added to AC-1 to AC-13; AC-6 and AC-9 are amended as stated):

- **AC-14 One booking widget**: the trip page renders `DeparturePicker` once, inside a booking widget.
  On phones it lives in a bottom sheet (a native modal `dialog`); from `lg` it shows inline in the
  sticky right card. No other element on the page is labelled Reserve. The phone sticky bar's button
  never is a bare link to `#dates`: with no date chosen it reads "Check availability" and opens the
  sheet; with a date chosen the bar shows the date, travelers, and live total, and its button reads
  "Continue" and opens the sheet. Reserving happens only from the widget's Reserve button. With no
  bookable departures the bar shows "No dates yet" and its button is disabled.
- **AC-15 Sheet behaviour**: the sheet opens with focus on its heading, traps focus, closes on its
  close button, on Escape, and on a backdrop tap, and keeps the chosen date and travelers when closed
  and opened again. Page scroll is locked while it is open. A link to `/trips/<slug>#dates` (checkout
  "choose another date", booking page) opens the sheet on phones and scrolls the card into view from
  `lg`. Crossing the `lg` breakpoint while open closes the modal. Under reduced motion the sheet
  appears without sliding.
- **AC-16 Widget contents**: date buttons in a wrapping grid (day, time, seats), the first 8 shown and
  "Show more dates" for the rest; travelers steppers always visible (limit from the chosen date's seats,
  else the platform maximum); the total always visible, computed by `bookingTotal` from the trip's
  prices, with each mandatory fee "paid on site" beneath it; Turnstile, the reserve error, the Reserve
  button, and the 10 minute hold line at the foot. Low seats show in `ink`, semibold, with no red dot;
  red stays for sold out and errors.
- **AC-17 Trip page first screen**: the photo box is about 40% of the phone screen and about 60% of
  the desktop screen, with the destination pill and title. Below it, before any other section: the
  price block on phones (price per person, estimate, child line, "+ mandatory fees paid on site"),
  the next date with its seats in neutral colours and "+ Compare", then the chips. At 375 by 812 the
  price, the next date, and the sticky button are visible without scrolling. The inline Dates section, its tab, and the red "Next
  date" box are removed; the section tabs read Overview, Details, What to expect, Agency.
- **AC-18 Checkout**: a step line "1 Date · 2 Details · 3 Pay" (current step marked, `aria-current`)
  heads the page; the phone order summary is open by default and lists pay now and each fee paid on
  the day; a field's error disappears as soon as the tourist changes that field and comes back only
  from the next submit; the nationality select starts with a "Most chosen" group from
  `platform.commonNationalities`, then every country A to Z.
- **AC-19 Booking page next steps**: a "What happens next" block after the confirmation card: that
  the confirmation was emailed (only when email delivery is on; the address is never shown, since
  anyone with the link can open the page), the pickup area and time, the free cancellation deadline as
  a date and time in Egypt time, and the support link when a number is set.
- **AC-20 Support blocks**: without `NEXT_PUBLIC_SUPPORT_WHATSAPP`, no "coming soon" text appears on
  any customer page, and the home and listing support bands, the trip page help block, and the
  checkout and booking support lines are not rendered. With the number set, all of them show real links
  as in spec 0010.
- **AC-21 Home**: the home page renders, in order: `HomeHero` (at most about 70% of the screen
  height, search visible), `FeaturedTrips`, `DestinationTiles`, `HowBookingWorks` (now carrying the
  trust facts: live seats, fees shown upfront, free cancellation, email confirmation when on),
  `AgencySpotlightSection`, `SupportBand` (only with a number), `ExploreCta`, footer. `PromiseSection`,
  `NumbersBand`, `DestinationStrip`, and `TrustSection` are no longer rendered on the home page
  (`NumbersBand` stays on `/about`). At 375px the first trip card starts within the second screen.
  Spec 0006 AC-6 (home reaches every agency) and AC-18 (the home surface shows the plain Verified
  mark) move from the removed partner row to `AgencySpotlightSection`: its "See all agencies" pill and
  each card's plain mark.
  *Amended 2026-12-05 (owner, after review):* `HowBookingWorks` (steps and trust facts) and
  `ExploreCta` are removed too; the order is `HomeHero`, `FeaturedTrips`, `DestinationTiles`,
  `AgencySpotlightSection`, `SupportBand` (only with a number), footer. The hero shows the admin's hero
  image, else the owner's Sharm el Sheikh bay photo (`public/images/home-hero.jpg`), and its column is
  wide enough on desktop for the title to take at most three lines. Every customer button is the
  `primary` blue (the `dark` variant and the header "Find a trip" pill included); white `light`
  buttons stay only on dark bands. Agency list cards show a photo: the cover of the agency's newest
  visible trip, else the logo on a tint.
- **AC-22 Listing filters**: on `/trips`, destination chips link to `/trips?dest=<slug>` and filter
  the list in place (the active chip marked, `aria-current`), combined with search, price, duration,
  and sort. The duration checkboxes and the sort select apply on change; price applies on blur or
  Enter; a `<noscript>` submit button keeps it working without JavaScript. The result count stays
  visible. An unknown `dest` is ignored. Filtered URLs stay out of the index (`listingIndexable`).
- **AC-23 Browse and detail templates**: browse pages (`/trips`, `/destinations`, `/destinations/
  <slug>`, `/agencies`, `/compare`, `/about`, `/contact`) open with the same compact `PageHero`, then
  their content. The destination page shows its trips right after the hero, with its facts as one
  line, not the ink panel. Detail pages (trip, agency) keep their own hero. Checkout and booking keep
  the reduced header on purpose (an enclosed checkout).
- **AC-24 One header**: every browse and detail page uses the same header items (logo, a "Menu"
  button with a three line icon and a visible label, search, Agencies, currency, language, "Find a
  trip"), transparent over a full photo hero (home and the browse page hero), solid elsewhere. Phones
  show the logo, Menu, search icon, and language; the currency picker moves into the Menu panel there.
  **Amended 2026-12-05 (owner review):** the Menu is removed. The header spans the full width: logo,
  page links (Destinations, Agencies, Compare, About, Contact) from 1280px, currency (every width),
  language, "Find a trip" (from 768px). Over a photo hero it sits on the photo, then sticks to the top
  in its solid look once the hero has scrolled away, and only then shows its search (the hero has its
  own). Other site pages: sticky and solid from the start. Checkout pages: unchanged. Phones reach the
  other pages through the footer. **Amended 2026-12-10 (owner):** the Menu is back below 1280px, a
  three line button in the place of the phone search icon, opening "Search trips" and the same five
  pages (`SiteMenu`).
- **AC-25 Fewer one off values**: no raw hex colour and no arbitrary font size (`text-[...]`) in the
  customer components and pages; headings use the type tokens (`text-display*`, `text-section*`,
  `text-h3`, `text-lead`, `text-body`, `text-small`), adding at most two new size tokens if a size is
  genuinely missing.
- **AC-6 amended**: the home order is AC-21's; the trip page information order is AC-17's.
- **AC-9 amended**: still no route, server action, data read, price, seat, hold, payment, or analytics
  change, except: the listing parses one more query parameter (`dest`, filtered in TypeScript like the
  others), and support blocks follow AC-20. `checkout_started` and every other event fire exactly as
  before.

### Feature design (round 4)

**Components changed**: `TripPageView` (compact hero, first screen block, aside widget, no Dates
section), `DeparturePicker` (grid, show more, travelers always visible, neutral low seats; markup
otherwise kept), `SectionTabs` (tabs list), `CheckoutHold` (field error clearing, nationality groups,
step line), `OrderSummary` (open on phones), the booking page (next steps), `SupportBand`,
`SupportLine`, `SupportLink` callers (hidden without a number), `ListingView` (dest chips, apply on
change), `parseListingParams` and `listingIndexable` (`dest`), the destination page, `/agencies`,
`/compare`, `PublicHeader` (one item set, Menu label), home page composition, `HowBookingWorks` (trust
facts row).

**New**: `BookingWidget` (`src/components/trips/booking-widget.tsx`, client): owns the sheet `dialog`,
the phone sticky bar, and the hash handling, and renders `DeparturePicker` once. The picker reports its
chosen date, travelers, and total upward through one callback so the bar can show them. In the admin
preview it renders inline with no dialog. `CheckoutSteps` (small server component). `ApplyOnChange`
(client helper that calls `requestSubmit()` on its form). All three go into `ui-registry.md`.

**Value sourcing**:

| Value | Source |
|---|---|
| Sticky bar total | `bookingTotal(adults, children, { adultPiasters, childPiasters })` from the trip's price columns, as the picker computes today |
| Seats per date | `/api/trips/<id>/departures`, refreshed as today |
| Bar date label | the chosen departure's `departsAt`, `formatDepartureDay` / `formatDepartureTime` |
| Most chosen nationalities | new `platform.commonNationalities` in `src/config/platform.ts`: `EG, SA, DE, GB, IT, RU, US, FR` (Egypt's main source markets; the owner may edit) |
| Support shown or hidden | `NEXT_PUBLIC_SUPPORT_WHATSAPP` set or not, through `whatsAppSupportUrl` (unchanged) |
| "Emailed" line on the booking page | the same email delivery flag the home page passes as `emailOn` |
| Free cancellation deadline | departure time minus `platform.freeCancellationHoursBeforeDeparture`, Egypt time |
| Pickup time | the departure time ("pickup time is the departure time", as today) |
| Listing destination filter | `dest` query parameter, matched against `destinationsWithTrips(trips)` slugs |

**Edge cases**: the chosen date sells out while the sheet is closed (the bar falls back to "Check
availability" and the sheet shows the existing "selected date gone" line); a reserve error shows inside
the sheet and keeps it open; Turnstile only renders inside an open sheet or the desktop card, and gets
a fresh token after any error (as today); hash `#dates` with no departures does nothing; the Android
back button leaves the page (accepted, see Consequences); Arabic mirrors the sheet and the bar.

**Security model**: unchanged. The booking page next steps never show the tourist's email or phone
(rule 3: the page opens for anyone with the link).

**Critical test scenarios**:
- e2e at 390px, EN and AR: open the trip page, tap "Check availability", choose a date and 2 adults,
  reserve from the sheet, reach checkout; the page never has two visible Reserve buttons (AC-14,
  AC-15, AC-16).
- e2e at 1280px: reserve from the sticky card (AC-14).
- e2e: `/trips/<slug>#dates` opens the sheet on a phone (AC-15).
- e2e: at 375 by 812 the price and sticky button are in the viewport on load (AC-17).
- e2e: submit checkout empty, fill one field, its error is gone and the others remain (AC-18).
- e2e and unit: without the support env, no "coming soon" text on home, trip, checkout, booking pages
  (AC-20).
- Unit: `parseListingParams` keeps a valid `dest` and drops an unknown one; `listingIndexable` is false
  with `dest` (AC-22); nationality options start with the common group (AC-18); the bar label helper
  returns "Check availability", "Continue", "No dates yet" by state (AC-14).
- Existing journeys (`checkout`, `departures`, `trips`, payment helpers) updated to open the sheet on
  phones, never weakened (AC-9).

### Decision (round 4)

Keep the round 3 look; rebuild the layouts on the marketplace pattern above. Calls made in this spec:
the picker moves into the sticky card on desktop (runner up: scroll to an inline picker, which is the
bug); field errors clear on edit (runner up: full client validation); the bar's chosen state says
"Continue" and opens the sheet instead of reserving directly (runner up: reserve from the bar, which
would run Turnstile inside a hidden dialog); trust facts move into "How booking works" and
`TrustSection` leaves the home page (runner up: keep both, which is the duplicate explainer of F11).

### Build plan (round 4)

Booking path first, because that is what failed for a real person; then browse pages; then
consistency.

1. `BookingWidget` with the sheet, sticky bar, and hash handling; `DeparturePicker` grid, show more,
   travelers always visible, neutral low seats; trip page compact hero, first screen block, aside
   widget, Dates section and tab removed, Compare moved; unit tests for the bar label helper,
   satisfies **AC-14**, **AC-15**, **AC-16**, **AC-17**.
2. Checkout step line, open phone summary, field error clearing, nationality groups and
   `platform.commonNationalities`; booking page next steps, satisfies **AC-18**, **AC-19**.
3. Support blocks hidden without a number (home, listing, trip, checkout, booking, contact), satisfies
   **AC-20**.
4. Home composition and `HowBookingWorks` trust facts; hero height, satisfies **AC-21**.
5. Listing `dest` chips, apply on change, `<noscript>` fallback, `parseListingParams` and
   `listingIndexable` tests, satisfies **AC-22**.
6. Browse template on `/agencies`, `/compare`, destination page; one header, satisfies **AC-23**,
   **AC-24**.
7. Type tokens in place of arbitrary font sizes and raw hex on customer pages, satisfies **AC-25**.
8. e2e updates and new scenarios (EN and AR at 390px, desktop at 1280px), `ui-registry.md`,
   `ui-rules.md` (booking widget, browse and detail templates), screenshots for the PR, satisfies
   **AC-9**, **AC-10**.

### Consequences (round 4)

**Positive**: one obvious way to book on every screen size; price and booking on the first screen;
a home page about half as long; filters that behave like filters; one header and two templates.

**Negative / trade-offs**: the owner's round 2 and 3 choices to show every reference section are
partly reversed (stickers, numbers band, strip leave the home page); the sheet adds a client component
and a dialog to test in two languages; the Android back button closes the page, not the sheet; hiding
support means a tourist has no contact path until the WhatsApp number is set, which makes that number
a launch blocker; e2e helpers that book must open the sheet first.

**Risks**: Turnstile inside a modal dialog on small screens (checked in the AR and EN phone e2e);
focus and scroll lock differences in iOS Safari (checked by hand on a real phone before merge);
wording of the new copy (owner approves in the PR).

## Follow-up

- If the owner later wants the staff side in the same look, a separate spec.
- Round 4: set `NEXT_PUBLIC_SUPPORT_WHATSAPP` before launch (owner step); without it no tourist can
  reach support.
- Round 4: run the 5 person test of the audit (section 9) on the round 4 build; client side
  validation on blur is the next step if checkout errors still trip people.
- Round 4: spec 0010 records "coming soon" without a number; this round replaces that behaviour on
  customer pages (note it in spec 0010).
- The XPay test mode end to end check (launch blocker) is unaffected and still owed.
