# 0008 rationale: trip comparison

Build spec: [index.md](index.md).

## Context

Brief §9 makes comparison a required launch feature: up to 3 trips, a fixed list of facts, side by side on desktop, swipeable on phones (§32), and never a ranking or a "best" pick. Brief test 10 checks that 3 trips stay readable on a phone. Position 09 is the owner's first cut if launch (2026-10-21) is at risk, so it must stay thin.

Tourists have no accounts (brief §15), so the picks need a home that is not a user record. The facts already exist from positions 02 and 03: inclusion checklist values for transport, meals, and accommodation; extra costs with a mandatory flag; pickup area; itinerary steps; live seats through `api.trip_departures`. There is no column for "main activities". Trip cards (spec 0005 AC-2, spec 0006 AC-2) are one link with nothing interactive inside, and the trip page has carried a disabled "Compare" button since spec 0003.

## Options considered

### Option 1: browser storage for picks, page rendered from its address (chosen)

`localStorage` holds up to 3 slugs for the bar and toggles; `/compare?trips=` is rendered on the server from that list.

**Pros**: no migration, no cookie, no new database surface; the page works without JavaScript and can be shared; reuses existing reads.
**Cons**: picks stay in one browser; storage can be blocked (handled by falling back to memory).

### Option 2: address only

Every add rewrites a link the tourist carries around.

**Pros**: no storage at all.
**Cons**: picks are lost when navigating between listing and trip pages unless every link carries them; awkward on every page.

### Option 3: server side picks in a cookie

A cookie holds the picks, read on every request.

**Pros**: server knows the picks everywhere; bar renders without hydration.
**Cons**: a cookie on every public request for a display feature; adds to consent and privacy surface; no benefit for correctness.

## Rationale

The forces are no accounts, a thin position that may be cut, and rule 2. Browser storage with an address driven page needs nothing from the database layer and leaves every fact to be read fresh on the server, so the comparison can never show a stale price or seat count. Option 2 makes navigation clumsy; Option 3 adds a cookie for no correctness gain.

## Owner answers (2026-10-14, asked in chat)

Trip page button plus a toggle on every card; picks in browser storage with the address on the page; main activities from itinerary step titles; **a fourth pick replaces the oldest** (the recommendation was to refuse); a sticky compare bar, combined into the Reserve bar on phone trip pages; at least 2 trips to compare; next 3 open dates with seats and the next date's seats as availability; "View trip" and "Remove" under each column; brief rows plus a mandatory fees row; stale trips dropped with a notice; look from existing tokens and UI; a swipeable table with sticky row labels on phones; `compare_started` and `compare_viewed`; the 06b estimate only on the price row; no migration.

## Calls made without asking

- **Slugs in the address**, not ids: readable, fixed after first publish, and public anyway. Runner up: ids.
- **Toggles render after hydration only**; without JavaScript there is no toggle rather than a dead button.
- **`/compare` is `noindex, follow`** with a parameterless canonical and stays out of the sitemap: comparisons are personal combinations.
- **A shared link does not overwrite the visitor's own picks**; only Remove and dropped trips change storage.
- **Date failures degrade per trip** ("Dates unavailable right now") instead of failing the page; a trips read failure is a 500, as on listing pages.
- **No caching**: every fact is read per request so seats and prices match the trip page.
- **Key inclusions capped at 8** with "+N more" to keep row heights readable on phones.
- **References**: none (as for spec 0007).

## Cross check (2026-10-14, Sonnet, read only)

Confirmed the helpers the spec leans on exist (`createPublicClient`, `publicTripDepartures`, `seatState`, `groupItinerary`, `durationMessage`, `formatDepartureDay`, `pageMetadata`, `agencyDisplayName`, `raiseAlert`) and that both events are declared. Found 20 completeness gaps and 6 soundness points; the owner chose "apply all recommended fixes". Applied: the trip page toggle moves to `TripPageView` (the picker returns early without dates and renders in the admin preview); one shared store with `useSyncExternalStore` and a Zod checked snapshot (per card state would not sync in one tab); "Sold out" versus "No dates available yet" as the card does (rule 2 consistency with `api.trip_departures`' 60 row cap); events with `trip_1` to `trip_3` (scalars only, joined ids could be redacted as phone numbers); phone width math (one full column plus a peek, 144 and 96 pixels); the sticky header inside a height capped scroll container on phones; the toggle on the cover corner above the stretched link; `CompareBar` as an explicit opt in with reserved padding; trip page wording reused through extracted functions; EGP only until 06b; `groupItinerary` order; `coverPath` dropped from storage; parsing rules for repeated parameters and what counts toward the notice; `RemoveLink` and `CompareCleanup`; a constant accessible name with `aria-pressed` and one status region; the swipe hint shown below 1024 pixels; real table semantics and a focusable region; event firing rules; a path aware `LocaleSwitch`; database seeded e2e trips; fallback messages; refresh on visibility; `Promise.allSettled` and `connection()`.

## Evidence: existing state read for this design (2026-10-14)

- `supabase/migrations/20261008143529_trips_catalog.sql`: `incl_*` checklist columns, `included_other`, `itinerary`, `extra_costs` with `mandatory` and `per`, `pickup_area`.
- `supabase/migrations/20261009073904_departures.sql`: `api.trip_departures` returns open dates after the cutoff with available seats (including 0).
- `src/lib/trips/queries.ts`: the trip page's anonymous read and its columns.
- `src/components/trips/departure-picker.tsx`: the disabled "Compare" placeholder button.
- `src/lib/observability/analytics.ts`: `compare_started` and `compare_viewed` already declared.
