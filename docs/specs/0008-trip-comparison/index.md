# 0008. Trip comparison: pick up to 3 trips and compare facts side by side

**Date**: 2026-10-14
**Status**: Accepted (ratified by owner 2026-10-14)

> Decision history (context, options considered, rationale, calls made without asking, cross check): [rationale.md](rationale.md).

## Summary

Tourists can pick up to 3 trips, from a trip card or the trip page, and open `/compare` to see them side by side: price, mandatory fees, duration, what is included, pickup, cancellation, and live dates and seats. The page only lists facts and never ranks or picks a "best" trip. Picks live in the visitor's browser (no account, no cookie), while the page itself is rendered from its address, so a comparison link can be shared. Nothing new is stored in the database.

## Requirements

**User stories**:
- As a tourist, I want to mark trips while I browse, so I can look at them together later.
- As a tourist, I want to see prices, fees, inclusions, and real dates for my picks side by side, so I can choose without opening each trip again.
- As a tourist on a phone, I want the comparison to stay readable, so I can decide on the go (brief test 10).

**Acceptance criteria**:

- **AC-1**: Every `TripCard` (listing, destination pages, home featured row, and the 08a agency pages once built) has a compare toggle: a button absolutely positioned on the cover at the end corner (opposite the Featured mark at the start corner), `z-10` above the card's stretched link, at least 44 pixels, so the card stays one link and the toggle sits outside it. On the trip page the toggle is rendered by `TripPageView` next to the Dates section (also when the trip has no dates), never in the admin preview; the disabled "Compare" placeholder in `DeparturePicker` is removed. Every toggle has the constant accessible name "Compare: <trip title>" with `aria-pressed`, and a visible label "Compare" or "Added". Toggles render only after hydration and reserve their space, so nothing shifts; without JavaScript they are absent and nothing else changes.
- **AC-2**: Picks are kept in `localStorage` under `leal_compare` as an ordered list of at most 3 `{ slug, title }`, oldest first, read through one module store (`useSyncExternalStore`, a cached snapshot, server snapshot `[]` so hydration never mismatches) that every toggle and bar shares in the tab; other tabs follow through the `storage` event. Stored JSON is checked by a Zod schema (slug pattern, title up to 120 characters, at most 3, no duplicates) and anything invalid counts as no picks. Pressing a picked trip's toggle removes it. Adding a fourth replaces the oldest and announces it in one polite status region mounted once per page and as a short notice in the bar (or under the trip page toggle on phones) for 6 seconds: "Replaced <old title> with <new title>. You can compare up to 3 trips." Storage reads and writes are wrapped in `try/catch`; with storage unavailable the store keeps the picks in memory for the current page and nothing errors. Stored titles are display only; only slugs ever leave the browser, in the `/compare` address.
- **AC-3**: `<CompareBar/>` is an explicit opt in mounted on the home page, `/trips`, destination pages, trip pages, and the 08a agency pages once built; it never appears on `/compare`, checkout, payment return, booking, or staff pages. With at least one pick it shows a fixed bar at the bottom: "N of 3 picked" with the picked titles truncated on one line (titles hidden below 360 pixels), "Compare (N)" linking to `/compare?trips=<slug>,<slug>[,<slug>]` in pick order, and "Clear". With 1 pick the Compare link is `aria-disabled` and not focusable as a link, and the bar says "Add one more trip to compare". Pages that mount the bar add bottom padding equal to the bar's height while it shows, so the footer and page end stay reachable. On trip pages below 1024 pixels the bar is not shown separately: the existing Reserve bar gains one slim row "Compare (N)" above the price, and the trip page's bottom padding grows by that row's height. The bar respects the global `scroll-padding-bottom` so it never covers a focused field.
- **AC-4**: `/compare` and `/ar/compare` render on every request (`connection()`, also in `generateMetadata`) from `?trips=`: one comma list of slugs (a repeated `trips` parameter uses only the first), trimmed, lowercased, deduplicated, values that fail the slug pattern dropped silently, the first 3 kept in the given order. The trips are read in one anonymous query (`createPublicClient`, RLS decides visibility). A valid slug that is unknown, unpublished, or of a disabled agency is dropped with the notice "One trip is no longer available and was removed." (ICU plural); invalid shapes and slugs beyond 3 never count toward it. A client `CompareCleanup` component removes the dropped slugs from storage when they are there. With 0 trips the page says "Pick trips to compare" with a link to `/trips`, and, when storage holds 2 or more picks, a "Compare your saved picks" link built on the client. With 1 trip it shows that column and an empty slot "Add another trip" linking to `/trips`.
- **AC-5**: Rows, in this order, one column per trip in the address order, all wording and formatting shared with the trip page (pure functions and messages extracted from `trip-page-view.tsx` where they are inline today): **Trip** (cover photo = first photo in `galleryOrder`, title, link to the trip page); **Agency** (`agencyDisplayName`, linking to `/agencies/<slug>` once 08a ships, else plain text); **Destination**; **Price** (adult price per person in EGP with the trip page's per person or per adult wording and `trip.price.childLine` when the trip has a child price; `trip.price.missing` when no price; EGP only, see Follow-up for 06b); **Mandatory fees paid on site** (each mandatory extra cost with its amount and unit as the trip page formats it, `extraCosts.varies` when it has no amount, else "None"); **Duration** (`durationMessage`, "Not stated" when empty); **Transportation**, **Meals**, **Accommodation** (the checklist value with the trip page's inclusion labels: "Included", "Not included", or "Not stated"); **Main activities** (the first 5 itinerary step titles in the trip page's `groupItinerary` order, else "Not stated"); **Pickup** (pickup area, else "Not stated"); **Key inclusions** (every checklist item marked included with the trip page's labels, then `included_other`, at most 8 shown and "+N more" linking to the trip page, else "Not stated"); **Cancellation policy** (the trip page's `cancellation.free` and `cancellation.late` lines from `platform.freeCancellationHoursBeforeDeparture`); **Available dates** (from `api.trip_departures` with `platform.bookingCutoffHours`: the first 3 rows with a free seat, each as `formatDepartureDay` and `formatDepartureTime` in a `<time>` with the trip page's `trip.dates.seatsAvailable` or `trip.dates.seatsLow` message by `seatState`, and one "Egypt time" note under the row; no rows at all: "No dates available yet"; rows but none with a seat: "Sold out", as the card's date line does); **Current availability** (the seats message for the first of those dates, else the same "No dates available yet" or "Sold out"). When the dates call for a trip fails, both date rows say "Dates unavailable right now" for that trip and an alert is raised. Under each column: "View trip" (trip page) and "Remove", a link to the same page without that slug, rendered by a client `RemoveLink` that also removes it from storage before navigating.
- **AC-6**: Nothing on the page ranks, scores, highlights a cheapest or "best" trip, sorts trips, or marks differences with colour (rule 2, brief §9). Every value comes from the database at request time; seats come only from `api.trip_departures` (rule 1). When the tab becomes visible again the page refreshes (`router.refresh()`), as the trip page's Dates section refetches on focus, so seats are never older than the last visit. Trip content is English, marked `lang="en" dir="auto"`; labels are in the page language.
- **AC-7**: The comparison is a real `<table>`: a `<caption>` (visually hidden), trip headers as `th scope="col"`, row labels as `th scope="row"`, `border-separate` so sticky cells keep their borders, no `display` change on table parts. Desktop (1024 pixels and up): the container does not scroll sideways, the header row is sticky while the page scrolls, and trip columns share the width equally. Below 1024 pixels: the table sits in a scroll container (`role="region"`, `aria-label` "Comparison table", `tabindex="0"` so keyboard users can scroll it) with a height capped to the viewport below the header so its own header row stays sticky inside it; the label column is sticky at the start edge (right in Arabic, `start-0`), at most 96 pixels wide with wrapping labels; trip columns are 144 pixels wide, so one full trip column and part of the next are visible at 390 pixels; scroll snap per column with `scroll-padding-inline-start` equal to the label width so snapping and focus never land under it; and "Swipe to see more" shows below the table whenever 2 or more trips are compared. Text never below 14 pixels, tap targets at least 44 pixels, no horizontal page scroll, logical Tailwind classes only, Western digits on Arabic pages. Works at 360, 390, 430 pixels and desktop in English and Arabic (brief test 10, §32), Safari snapping checked in right to left.
- **AC-8**: `compare_started` fires only when a tourist's own action in this tab takes the picks from 0 to 1 (never on hydration or a change from another tab), with `trip_id` and `source` (`card` or `trip_page`). `compare_viewed` fires once per distinct slug list per page view of `/compare` with 2 or more trips (keyed with a ref as `TripViewed` does, so a Remove that leaves 2 or more fires it again for the new list), with `trip_count`, `trip_1` to `trip_3` (each an exact trip id), and `locale`. No personal data. `/compare` uses `pageMetadata` with `indexable: false` (`noindex, follow`) and a canonical to `/compare` without parameters, and stays out of the sitemap. `LocaleSwitch` keeps `trips` only on `/compare` (the kept parameters become path aware, with tests).
- **AC-9**: The home hero's supporting line restores "Compare" ("Compare trips, check live availability, and reserve directly online."), as spec 0005 deferred to 09.
- **AC-10**: End to end tests at 390 pixels in English and Arabic, with trips seeded straight into the local database (at least 4 published trips with dates, one with a child price, one with a mandatory fee, one with an itinerary, plus one unpublished trip): pick 3 trips from the listing, pick a fourth from a trip page and see the oldest replaced, open the comparison, read every row for each trip, scroll to the third column, remove one and see the address follow, open a link with the unpublished slug and see the notice, then go back to `/trips` and see the bar reflect the removal (brief test 10).

## Decision

**Chosen option**: Option 1: Browser storage for picks, address driven server rendered page, existing reads only.

No migration: picks live in `localStorage`, `/compare?trips=` is rendered on the server from one anonymous trips read plus the existing `api.trip_departures` per trip.

## Rationale

Reasoning and options: see [rationale.md](rationale.md).

## Feature design

**Data model sketch**: no table, column, or migration. Reads only:

| Read | Source | Columns |
|---|---|---|
| Compared trips | `trips` by `slug in (...)` (at most 3), anonymous, RLS | id, slug, title, price_per_person_piasters, child_price_per_person_piasters, child_max_age, duration_hours, duration_days, duration_nights, incl_transport, incl_meals, incl_accommodation, incl_guide, incl_equipment, incl_entry_tickets, included_other, itinerary, extra_costs, pickup_area; agency (slug, name, name_ar); destination (slug, name); media (kind, storage_path, position, caption, created_at) for the cover |
| Dates and seats | `api.trip_departures(trip_id, platform.bookingCutoffHours)` per trip through `publicTripDepartures`, three calls with `Promise.allSettled` | id, departs_at, available_seats (up to 60 rows, sold out ones included) |
| Browser picks | `localStorage["leal_compare"]` | `[{ slug, title }]`, 0 to 3 |

**State transitions**: none.

**API surface**:

| Endpoint | Method | Key inputs | Key outputs | Auth | Key errors |
|---|---|---|---|---|---|
| `/[locale]/compare` | GET page | `trips`: comma list of slugs | the AC-5 table, notices | public | none (bad values dropped; empty state) |
| `parseCompareSlugs(searchParams)` (`src/lib/compare/params.ts`) | pure | raw `trips` value | `{ slugs }` (0 to 3) | none | none |
| `loadComparedTrips(slugs)` (`src/lib/compare/queries.ts`) | server | up to 3 slugs | trips in slug order, `dropped` slugs | anonymous client | database error throws (500 page, Sentry) |
| `loadCompareDates(tripIds)` | server | trip ids | per trip: rows or `failed` | anonymous client | a failed call raises an alert, its trip shows "Dates unavailable right now" |
| `buildCompareRows(trips, dates, locale)` (`src/lib/compare/rows.ts`) | pure | trips, dates | AC-5 rows as display values | none | none |
| `compareStore` (`src/components/compare/compare-store.ts`) | client module | add, remove, clear, subscribe | picks, replaced notice | browser | storage unavailable: memory only |
| `CompareToggle`, `CompareBar`, `CompareTable`, `RemoveLink`, `CompareCleanup`, `CompareViewed` | components | as named | AC-1 to AC-8 | browser or server | none |

**Value sourcing**:

| Action | Value displayed | Source |
|---|---|---|
| Which trips | slugs and order | `?trips=` through `parseCompareSlugs` |
| Toggle on cards | slug, title, trip id | the card's trip (`TripCard` props) |
| Toggle on trip page | slug, title, trip id | `TripPageView`'s trip |
| Bar | titles, count | the compare store |
| Trip, agency, destination | title, names, slugs, cover | the anonymous trips read; cover = first photo in `galleryOrder` |
| Price | adult, child, child age | `price_per_person_piasters`, `child_price_per_person_piasters`, `child_max_age`, trip page wording |
| Mandatory fees | label, amount, unit | `extra_costs` items with `mandatory = true`, trip page formatting |
| Duration | text | `durationMessage` |
| Transportation, meals, accommodation | value | `incl_transport`, `incl_meals`, `incl_accommodation` (null = "Not stated") |
| Main activities | up to 5 titles | `itinerary` titles in `groupItinerary` order |
| Pickup | area | `pickup_area` |
| Key inclusions | list | checklist columns equal to `included` (trip page labels), then `included_other` |
| Cancellation | text | `cancellation.free` and `cancellation.late` with `platform.freeCancellationHoursBeforeDeparture` |
| Dates, availability | dates, seats, sold out | `api.trip_departures` rows; first 3 with `available_seats > 0`; wording from `trip.dates.*` by `seatState` and `platform.lowSeatsThreshold` |
| Times | Egypt time | `formatDepartureDay`, `formatDepartureTime` (`Africa/Cairo`) |
| Replaced notice | old and new title | the store before and after the add |
| Events | trip ids | `trip_1` to `trip_3` from the loaded trips; `trip_id` from the toggle's props |

**Key invariants**:
- At most 3 trips everywhere: storage schema, address parsing, and the page.
- Every fact shown comes from the database on that request; storage only holds what to ask for.
- No ordering, scoring, or highlighting between trips (rule 2); column order is the address order.
- Seat and date wording matches the trip card and trip page for the same data (rule 2); seats come only from `api.trip_departures` (rule 1).

**Security model**: public, anonymous, read only. RLS decides visibility, so a draft or hidden trip's slug reveals nothing beyond "no longer available". No personal data is stored or sent; slugs are public. Stored values are schema checked and only titles are shown from them, as escaped text (rule 11). The page makes four reads per request (one trips query, three date calls), the same order as a trip page; public read rate limits stay on the G1 agenda.

**Configuration required**: none. `src/config/platform.ts` gains `compareMax: 3`, `compareDatesShown: 3`, `compareActivitiesShown: 5`, `compareInclusionsShown: 8`.

**Critical test scenarios**:
- Happy path: pick 3 from cards, open `/compare`, every row filled from the database with trip page wording, verifies **AC-1**, **AC-3**, **AC-4**, **AC-5**
- Failure case: fourth pick replaces the oldest and every toggle updates; an unpublished slug is dropped with a notice and cleaned from storage; storage blocked still works for the view; a failed dates call shows "Dates unavailable right now", verifies **AC-2**, **AC-4**, **AC-5**
- Phone: 390 pixels in Arabic, label column sticky at the right, header sticky inside the container, scroll to the third trip, no page scroll sideways, keyboard can scroll the region, verifies **AC-7**, **AC-10**
- Rule 2: no sort, rank, or highlight; a trip whose dates are all sold out says "Sold out" as its card does, verifies **AC-5**, **AC-6**

## Build plan

One slice, no migration; logic tests first (parsing and row building decide what tourists see).

1. **Shared trip page formatting**: extract the price, fees, cancellation, and inclusion label helpers inline in `trip-page-view.tsx` into pure functions (`src/lib/trips/display.ts`) used by both pages, with unit tests and the trip page unchanged, satisfies **AC-5**
2. **Logic with unit tests** `src/lib/compare/params.ts` (`parseCompareSlugs`) and `rows.ts` (`buildCompareRows`: every AC-5 row, the dates rules incl. sold out and failed), satisfies **AC-4**, **AC-5**, **AC-6**
3. **Data layer** `src/lib/compare/queries.ts` (`loadComparedTrips`, `loadCompareDates` with `Promise.allSettled` and alerts), unit tests with the Supabase mock, satisfies **AC-4**, **AC-5**
4. **Client store** `compare-store.ts` (Zod checked storage, memory fallback, cap and replace, cross tab sync, `useSyncExternalStore` hook, `compare_started` on local 0 to 1), unit tests, satisfies **AC-2**, **AC-8**
5. **Toggle and bar**: `CompareToggle` on `TripCard` (cover corner, `z-10`) and in `TripPageView` (placeholder removed from `DeparturePicker`), `CompareBar` mounted on the listed pages with reserved padding, the slim row in the phone Reserve bar, one status region, satisfies **AC-1**, **AC-2**, **AC-3**
6. **Page** `/[locale]/compare`: `CompareTable` (table semantics, sticky header and label column, scroll region, snap, swipe hint), notices, empty states, `RemoveLink`, `CompareCleanup`, `CompareViewed`, refresh on visibility, metadata; path aware `LocaleSwitch` keeping `trips` on `/compare` with tests, satisfies **AC-4**, **AC-5**, **AC-6**, **AC-7**, **AC-8**
7. **Home hero line** and messages in `en.json` and `ar.json` (ICU plurals, "Not stated", "Dates unavailable right now"); browser pane checks at 360, 390, 430 pixels and desktop in both languages, satisfies **AC-7**, **AC-9**
8. **End to end** `e2e/compare.spec.ts` with database seeded trips (brief test 10, English and Arabic), satisfies **AC-10**
9. **Docs**: `architecture.md` "Comparison (position 09, spec 0008)", `ui-registry.md` rows, build plan 09 row, specs 0005 and 0006 card ACs amended, spec 0005 follow-up ticked, satisfies **AC-1**, **AC-9**

## Consequences

**Positive**:
- No migration and no new database surface; only existing proven reads.
- Shareable comparison links; the page works without JavaScript from its address.
- The trip page and comparison share one set of formatting functions, so their wording cannot drift.
- Brief test 10 is automated.

**Negative / tradeoffs**:
- Picks are per browser: switching device loses them (no accounts in the pilot, brief §15).
- "Main activities" is derived from itinerary titles, so its quality depends on how admins name steps; a trip with no itinerary shows "Not stated".
- Key inclusions lists only what is included, so a checklist item marked "not included" reads the same as one not stated in that row (owner chose the brief rows without a "Not included" row).
- Every `TripCard` gains a control on its cover, and spec 0005 AC-2 and spec 0006 AC-2 ("no compare control") are amended to allow it.
- On phones the table shows one full trip column at a time with the next peeking, so reading across 3 trips needs a swipe.
- Four reads per `/compare` request with no cache, like the trip page.

**Neutral**:
- Cancellation policy is the same platform rule for every trip today; the row still shows it because the brief lists it.
- 08a agency pages mount the bar and the card toggle comes with `TripCard` when 08a is built.

## Follow-up

- [x] Amend spec 0005 AC-2 and spec 0006 AC-2 in place (cards gain the compare toggle on the cover) when this spec is accepted.
- [x] Tick spec 0005's follow-up about restoring "Compare trips" once AC-9 ships (2026-11-19).
- [x] (Done with position 09, 2026-11-19, since 06b had shipped.) When 06b ships: the compare price row shows the adult price estimate with spec 0005 AC-25's note ("about", you pay in EGP, rates updated, credit link), like the trip page.
