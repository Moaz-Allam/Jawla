# 0007. Agency portal: dashboard, trips, seat control, bookings

**Date**: 2026-10-14
**Status**: Accepted (ratified by owner 2026-10-14)

> Decision history (context, options considered, rationale, calls made without asking, cross check): [rationale.md](rationale.md).

## Summary

Each agency gets a small portal where it sees its trips, its departures with live seat numbers, and the bookings on them. The agency can raise or lower the seats on a future departure, but never below what is already sold or held, and the database enforces that. It also sees the lead traveler's name and phone on confirmed bookings, until 7 days after the trip leaves. Everything is read through five new database functions that return only the agency's own rows and only the allowed columns; the one table policy that changes is narrowed, so our team's internal notes about an agency stop being readable by that agency.

## Requirements

**User stories**:
- As an agency, I want to see my upcoming departures and how many seats are sold, held, and free, so I know what to prepare.
- As an agency, I want to add seats or remove unsold seats on a departure, so the site sells exactly what I can deliver.
- As an agency, I want to see the bookings on my trips with the lead traveler's name and phone, so I can run the pickup.
- As an agency, I want to see my profile and contact details as Leal holds them, so I can tell the team when something is wrong.

**Acceptance criteria**:

- **AC-1**: The portal has five pages in English and Arabic (right to left): `/portal` (dashboard), `/portal/trips`, `/portal/trips/<trip id>`, `/portal/bookings`, and `/portal/profile`, each also under `/ar`. Only an active agency login whose "must change password" mark is cleared sees them. A signed out visitor goes to the login page; an admin goes to `/admin`; a login on a temporary password goes to the password page; a disabled user or agency goes to "access disabled" (the existing `requireStaffPage("portal", locale)` routing, called from `portal/layout.tsx`). A `portal/not-found.tsx` renders the portal's own 404 inside the portal frame. Every portal page is `noindex`, never session recorded (`StaffPrivacy`), and renders on every request, so numbers are never cached.
- **AC-2**: Every portal page shares one header (in `portal/layout.tsx`): the Leal logo, "Agency portal", the agency name (`name_ar` on Arabic pages when set, else `name`), the language switch, "Change password", and "Sign out", then a navigation bar with Dashboard, Trips, Bookings, and Agency. The current page's link carries `aria-current="page"`. On phones the bar scrolls sideways inside itself and never makes the page scroll sideways.
- **AC-3**: The dashboard shows two sections. "Next departures": the agency's next 5 scheduled departures leaving after now (all its published and unpublished trips), ordered by departure time, then trip title, then id, each with trip title, date and time in Egypt time (labelled "Egypt time"), allocated, confirmed, held, and available seats, linking to that trip's departures page; then "All trips". "Recent bookings": the 5 most recently confirmed bookings (AC-8 rows, `confirmed_at` newest first, then reference) with reference, trip, departure date, travelers, and status, without contact details; then "All bookings". Each section has its own empty state ("No upcoming departures." / "No bookings yet."). No totals, charts, or money appear (brief §B).
- **AC-4**: `/portal/trips` lists the agency's trips with status `published` or `unpublished`, ordered by title, then id, each showing title, a status badge (Published or Unpublished), destination name, adult price in EGP with "per person", or, when the trip has a child price, "per adult" plus "Children up to N: EGP X" (N from `child_max_age`), and the next scheduled departure after now in Egypt time (or "No upcoming dates"). Each row links to `/portal/trips/<id>`; a published trip also has "View on site" (`/trips/<slug>` in the page's language). Drafts never appear. With no trips the page says "Our team is preparing your trips. They appear here once published."
- **AC-5**: `/portal/trips/<id>` shows the trip's title and status badge and its departures. The page renders the portal 404 unless the id is a valid uuid present in `api.agency_trips()` (unknown, draft, malformed, and another agency's ids look the same). The default view lists scheduled departures leaving after now, ordered by departure time, then id, 25 per page with numbered pages, each with Egypt time date and time, allocated, confirmed, held, available, a bookings count (AC-8 bookings on that departure) that links to `/portal/bookings?departure=<id>` when above 0 and is plain text "0 bookings" otherwise, and the seat editor (AC-6). "Past and cancelled" (`?view=past`) lists departures that are cancelled or have left, newest first, then id, 25 per page, read only, with their final counts and a "Cancelled" label (also when a cancelled departure has left) or "Departed", and the same bookings link. A page past the last redirects (307) to the last; page 1 never redirects.
- **AC-6**: The seat editor on each upcoming departure is a "Total seats" number field with minus and plus buttons stepping by 1 between 0 and 500 (never limited to the floor, so a save below it reaches the database), prefilled with the current allocation, a hint "Minimum N (C confirmed, H held)" from the page load (held means "reserved during checkout right now"), and Save. The typed value lives in client state keyed by the departure id. Saving calls the server action, which validates with Zod and calls `api.agency_set_departure_seats`. On success the row shows "Saved." and the fresh allocated, confirmed, held, and available counts. Saving the current value changes nothing and writes no audit entry. The public trip page and checkout use the new allocation on their next read (brief test 6: adding 5 seats raises the available count by 5 at once). Each change writes one `departure.updated` audit entry in the same transaction with the agency user and role `agency` as actor and the old and new `allocated_seats` (rule 7).
- **AC-7**: Refusals keep the typed value, refresh the page's counts (`revalidatePath("/[locale]/portal", "layout")` in the action, then the client calls `router.refresh()`), and say why: below the floor, "You can't go below N seats: C confirmed and H held right now." with N, C, and H read by the database under the departure lock at save time (brief test 5); the departure has left, "This departure has already left."; the departure was cancelled, "This departure was cancelled."; blank, decimal, negative, above 500, or not a number, a field error "Enter a whole number from 0 to 500." (checked in the browser and again by Zod; the database also refuses `invalid_seats`); a departure that is not the agency's, is on a draft, or does not exist, "This departure is no longer available."; the session ended or access changed (`unauthenticated`, `access_disabled`, `must_change_password`, `forbidden`), the existing staff messages with a sign in link. The departed, cancelled, and unavailable cases move the row out of the upcoming list after the refresh. Any other failure is caught in the action, reported to Sentry without departure or tourist data, and shown as "Something went wrong. Nothing was changed."
- **AC-8**: `/portal/bookings` lists the agency's bookings that were ever confirmed (`confirmed_at` is set): reference, trip title, departure date and time in Egypt time, adults, children, status (Confirmed, Completed, Cancelled by tourist, Cancelled by agency, Cancelled by Leal), and the lead traveler columns of AC-9. Filters are a plain GET form that works without JavaScript: `when` (`upcoming`, the default: departure after now; `past`: departure at or before now), `trip` (a select of the agency's AC-4 trips), and `ref` (a booking reference, any case, with or without `BK-`, exact match). `departure` is set by AC-5 links: it is checked with `api.agency_departures(p_departure_id => ...)`, shown as a removable chip with the trip title and date, and when it is set `when` and `trip` are ignored. *(Amended 2026-11-19, owner:)* a valid `ref` also ignores `when` and `trip`, so a reference finds its booking whether the departure is upcoming or past (migration `agency_bookings_reference_any_time`). Invalid or foreign `when`, `trip`, `departure`, and `page` values are dropped silently (a missing, zero, or non whole `page` is 1). A `ref` that is not a valid reference shape counts as a search with no match (not as no search). Upcoming is ordered soonest departure first, past newest departure first, then by reference. 25 per page with numbered pages; a page past the last redirects (307) to the last, page 1 never redirects. Empty states: "No bookings here yet." and, with any filter, "No bookings match." with "Clear filters". No holds, pending payments, never confirmed cancellations, prices, totals, or payment data appear.
- **AC-9**: A booking row shows the lead traveler's full name (traveler position 1, `dir="auto"`) and phone (plain text, left to right, E.164 as stored) only when its status is `CONFIRMED` or `COMPLETED` and its departure's `departs_at` is later than now minus 168 hours (7 days, database clock). Otherwise both cells say "Not shown", and the page explains once under the table: "Contact details show for confirmed bookings until 7 days after the trip." The agency never sees the lead email, nationality, other travelers' names, the address hash, analytics id, tokens, or any payment record. Name and phone cells are masked from any recording (`ph-no-capture`, `data-ph-mask`) and never logged.
- **AC-10**: `/portal/profile` shows, from `api.agency_profile()`, the agency's public profile read only (name, Arabic name, title (`tagline`), office area, founding year, logo through `mediaUrl` or an initials tile) and its private contacts read only (phone, WhatsApp, email, contact person; "Not set" when empty), with "To change these, message the Leal team." Our team's internal `notes` are never returned to the agency: the `agency_contacts` select policy becomes admin only. Below, the existing own login card (email, display name and phone form, spec 0002 AC-11) moves here from the dashboard. This takes the 02b "private contacts portal card" (spec 0003) into 07.
- **AC-11**: All agency reads go through five `api` security definer functions (Feature design) that return rows only for `private.my_agency_id()`, only for trips with status `published` or `unpublished`, and only the columns listed there. An admin, a login on a temporary password, and a disabled agency get no rows from the read functions and `not_found` from the write; anonymous callers cannot execute them (`42501`). A signed in agency reads zero rows from `trips`, `departures`, `bookings`, `booking_travelers`, `payments`, `refunds`, and now `agency_contacts` directly, and an `update` on `departures` changes nothing (no agency policy). pgTAP proves each case, and pgTAP `005` lists the five new functions with `authenticated` as the only grantee.
- **AC-12**: `private.guard_departures`, on UPDATE only, lets a non admin caller through only when `private.my_agency_id()` is not null and equals the trip's agency, the trip is `published` or `unpublished`, the departure is `scheduled` and leaves after `clock_timestamp()`, and the only differing column is `allocated_seats` (compared as `to_jsonb(new) - 'updated_at'` against `to_jsonb(old) - 'updated_at'` before the guard sets any timestamp); the usual seat range and floor checks then apply. Every other non admin change, and every non admin INSERT or DELETE, still raises `forbidden`. Admin and `system` behaviour is unchanged (pgTAP `030` passes; its "(position 07)" label is renamed).
- **AC-13**: Rule 1 holds under concurrency: a seat decrease racing a checkout hold, and a seat decrease racing a late `apply_payment_result` confirmation, on the same departure in two sessions, never leave `allocated_seats < confirmed + held`; one side is refused or the late payment is refunded as `seats_unavailable` (pgTAP race test in two sessions, as `041`).
- **AC-14**: Every portal page works at 360, 390, and 430 pixels and on desktop, in English and Arabic right to left, with logical Tailwind classes only, Western digits, plural forms from ICU messages (Arabic included), tap targets of at least 44 pixels, text never below 14 pixels, and no horizontal page scroll. Below 640 pixels, departure and booking tables render as stacked cards with the same fields and labels.
- **AC-15**: End to end tests at 390 pixels, in English and in Arabic, using the fake payment journey helpers of `e2e/payment.spec.ts` and `e2e/support` to create a confirmed booking and a live hold on a Demo Agency trip: an agency signs in, opens the trip's departures, adds 5 seats and the public trip page shows 5 more available (brief test 6); a save below confirmed plus held is refused with the AC-7 message and the allocation is unchanged (brief test 5); the agency sees the booking with the lead name and phone; an admin opening `/portal` lands on `/admin`.
- **AC-16**: The portal sends no custom analytics events, and no portal page or action puts a tourist name or phone into a log line, an error report, or a URL. `ref` joins the parameters `stripSensitiveParams` removes (`src/lib/observability/pii.ts`), so a booking reference typed in the filter never reaches PostHog page views, Sentry, or Vercel Analytics. Server code never calls the functions with `rpc(..., { get: true })`, so filter values stay out of request URLs.

## Decision

**Chosen option**: Option 1: Narrow `api` security definer functions for every agency read and the one seat write, plus a guard change.

The agency gets five functions that return exactly its allowed rows and columns and one write path that only changes seats; the only policy change is narrowing `agency_contacts` select to admins.

**Implementation skills**: `supabase` (`supabase/agent-skills`, `.claude/skills/supabase/`) · `supabase-postgres-best-practices` (`supabase/agent-skills`, `.claude/skills/supabase-postgres-best-practices/`)

## Rationale

Reasoning and options: see [rationale.md](rationale.md).

## Feature design

**Data model sketch**:

No new table or column. One migration, `*_agency_portal.sql`, adds five functions, changes one guard, and replaces one policy. The portal reads these existing columns:

| Entity | Columns the portal can reach | Through |
|---|---|---|
| `agencies` | name, name_ar, tagline, office_area, founded_year, logo_path | `api.agency_profile` (the existing own row RLS read stays for the staff session header) |
| `agency_contacts` | phone, whatsapp, email, contact_person (never notes) | `api.agency_profile`; select policy `agency_contacts_select` becomes admin only |
| `trips` | id, title, slug, status, destination name, `price_per_person_piasters`, `child_price_per_person_piasters`, `child_max_age` | `api.agency_trips` |
| `departures` | id, trip id and title, `departs_at`, status, `allocated_seats`, seat counts from `private.departure_seat_counts` | `api.agency_departures`, write through `api.agency_set_departure_seats` |
| `bookings` | reference, trip, departure, adults, children, status, `confirmed_at`, `cancelled_at`, `lead_phone` (windowed) | `api.agency_bookings` (filtered on the indexed, guard enforced `bookings.agency_id`) |
| `booking_travelers` | `full_name` where `position = 1` (windowed) | `api.agency_bookings` |

Relationships used: agency 1:N trips 1:N departures 1:N bookings 1:N booking_travelers. Every function filters on `my_agency_id()` and on the trip being `published` or `unpublished`.

**State transitions**: none new. Departures stay `scheduled → cancelled` (admin only); bookings keep spec 0004's machine. The agency changes only `allocated_seats`.

**API surface**:

| Endpoint | Method | Key inputs | Key outputs | Auth | Key errors |
|---|---|---|---|---|---|
| `api.agency_profile()` | RPC (stable, definer) | none | name, name_ar, tagline, office_area, founded_year, logo_path, phone, whatsapp, email, contact_person | `authenticated`; own agency only | none (no row) |
| `api.agency_trips()` | RPC (stable, definer) | none | id, title, slug, status, destination_name, price_per_person_piasters, child_price_per_person_piasters, child_max_age, next_departs_at; ordered title, id | same | none (no rows) |
| `api.agency_departures(p_trip_id uuid default null, p_past boolean default false, p_departure_id uuid default null, p_limit int default 25, p_offset int default 0)` | RPC (stable, definer) | trip (null = all own trips), past flag (`status = 'cancelled' or departs_at <= now()`), one departure (ignores the other filters), limit clamped 1 to 100, offset clamped 0 or more | id, trip_id, trip_title, departs_at, status, allocated_seats, confirmed_seats, held_seats, available_seats (never below 0), departed, booking_count, total_count; ordered departs_at then trip title then id, descending for past | same | none (no rows) |
| `api.agency_bookings(p_view text default 'upcoming', p_trip_id uuid default null, p_departure_id uuid default null, p_reference text default null, p_limit int default 25, p_offset int default 0)` | RPC (stable, definer) | view `upcoming`, `past`, or `recent` (confirmed_at newest first, ignores time, contacts null), filters (a departure ignores view time and trip), paging clamped as above | reference, trip_id, trip_title, departure_id, departs_at, adults, children, status, confirmed_at, cancelled_at, lead_name, lead_phone, total_count | same | `invalid_view` for any other view |
| `api.agency_set_departure_seats(p_departure_id uuid, p_seats int)` | RPC (volatile, definer) | departure, new total 0 to 500 | allocated, confirmed, held, available after the call | same; own departure only | in this order: `not_found` (missing, foreign, draft trip, or no agency), `departure_cancelled`, `departure_departed`, `invalid_seats` {min 0, max 500} (null too), `allocation_below_floor` {floor, confirmed, held} |
| `setDepartureSeats` | server action (`src/lib/portal/actions.ts`) | departureId uuid, seats int (Zod) | `ok({ counts })` or `fail(code)` with detail, from `@/lib/actions/result`; revalidates `/[locale]/portal` with `"layout"` | `requireStaff({ role: "agency" })` | maps the codes above and the access codes (AC-7); catches anything else as `unexpected` |
| `/[locale]/portal`, `/portal/trips`, `/portal/trips/[id]`, `/portal/bookings`, `/portal/profile` | GET pages | `view`, `page` (trip page); `when`, `trip`, `ref`, `departure`, `page` (bookings) | AC-3 to AC-10 | `requireStaffPage("portal", locale)` in `portal/layout.tsx` | portal 404 for a trip id not in `agency_trips` |

`api.agency_set_departure_seats` locks the departure row (`for update`), then checks in the order above using `clock_timestamp()` (the transaction's `now()` goes stale after a lock wait), reads `private.departure_seat_counts` under that lock, raises `allocation_below_floor` with `{"floor", "confirmed", "held"}` itself, returns the counts without writing when `p_seats` equals the current allocation, and otherwise updates `allocated_seats`, so the guard (AC-12) checks again and the audit trigger records the change.

**Paging**: every list function returns `total_count` as a window count on each row. When a page above 1 comes back empty, the loader calls again with offset 0 and limit 1 to read the total, then redirects (307) to the last page; an empty page 1 is the empty state.

**Value sourcing**:

| Action | Value produced / displayed | Source |
|---|---|---|
| Every page | which agency | `private.my_agency_id()` in the database (from the session), never a URL or form value |
| Header | agency name | `requireStaffPage` staff session (`agency.nameAr` on Arabic pages when set, else `agency.name`), as today |
| Dashboard, trip page | allocated, confirmed, held, available | `private.departure_seat_counts` via `api.agency_departures` (rule 1), available clamped at 0 |
| Everywhere | departure date and time, "Egypt time" | `departures.departs_at`, formatted with `timeZone: "Africa/Cairo"` (`src/lib/departures/time.ts`) |
| Upcoming vs past, "departed" | the current time | database `now()` in the read functions, `clock_timestamp()` in the write; the page never decides with the server or browser clock |
| Trips page | destination name, prices, child age | `destinations.name`, `trips.price_per_person_piasters`, `trips.child_price_per_person_piasters`, `trips.child_max_age` (piasters shown as EGP) |
| Trips page | next date | earliest `departures.departs_at` with status `scheduled` and after now, any seats, no sales cutoff |
| Trips page | "View on site" link | `trips.slug`, shown only when `status = 'published'` |
| Trip page | 404 or not | presence of the id in `api.agency_trips()` |
| Seat editor hint | minimum | `confirmed_seats + held_seats` from the page load |
| Seat refusal message | floor, confirmed, held | `allocation_below_floor` detail from `api.agency_set_departure_seats`, read under the lock |
| Bookings count and link | N | `booking_count`: bookings on that departure with `confirmed_at` set |
| Bookings page | departure chip | `api.agency_departures(p_departure_id => id)` (trip title, `departs_at`); no row means the parameter is dropped |
| Bookings page | status label | `bookings.status` mapped in `src/lib/portal/labels.ts` |
| Bookings page | lead name | `booking_travelers.full_name` where `position = 1` |
| Bookings page | lead phone | `bookings.lead_phone` |
| Bookings page | whether name and phone show | database: view is not `recent`, status in (`CONFIRMED`, `COMPLETED`), and `departures.departs_at > now() - interval '168 hours'`; the 168 hours is a constant in the function, mirrored as `platform.agencyContactDays` (7) for the explanation text only |
| Bookings page | normalized reference | `src/lib/portal/params.ts`: trim, uppercase, add `BK-` when missing, must match the reference alphabet of spec 0004 (6 characters; letters O, I, L are not mapped), else "no match" |
| Bookings page | total and page count | `total_count` from the function (see Paging); page size `platform.portalPageSize` (25) |
| Dashboard | how many rows | `platform.portalDashboardItems` (5) |
| Profile page | public fields, contacts, logo address | `api.agency_profile()`; logo through `mediaUrl(logo_path)` |

**Key invariants**:
- An agency reads and writes only rows of its own trips with status `published` or `unpublished`; enforced inside every function and the guard, not by the page.
- `allocated_seats` never drops below `confirmed + held` (rule 1): checked by the function under the row lock and again by the guard.
- An agency changes nothing on a departure except `allocated_seats`, only by UPDATE, only on a scheduled departure leaving after `clock_timestamp()` (guard).
- The 168 hour contact window and the clamps (limit 1 to 100, seats 0 to 500) live in SQL, never in caller parameters, so calling the RPC directly with other values changes nothing.
- No new grant on any table; the functions are the only agency door. Every new function revokes PUBLIC execute and grants `authenticated` only (pgTAP `005`, `010`). `agency_contacts` select narrows to admins.
- Lock order: the seat function locks only the departure row, which checkout and `apply_payment_result` take after their booking and payment locks, so it adds no deadlock path.

**Security model**:
- Agency login: reads its own profile and contacts (no notes), trips, departures, seat counts, confirmed bookings with the windowed lead name and phone. Writes only `allocated_seats` through one function.
- Admin: unchanged (admin pages and policies, incl. `agency_contacts`); the agency functions return nothing for an admin (no `my_agency_id`).
- Anonymous: cannot execute any of the five functions (`42501`).
- Tourist personal data (rule 3, brief §23): only lead name and phone, only for confirmed bookings, only until 168 hours after departure. This goes beyond brief §22 and §23 by owner decision on 2026-10-14. Reads of that data are not audited (noted for G2). Portal pages are not recorded and the cells are masked anyway.
- Audit (rule 7): seat changes recorded by the existing `departure.updated` trigger with the agency user and role as actor.
- No rate limit: only signed in agency logins can call, and each write is one row update.

**Configuration required**: none new (no env vars). `src/config/platform.ts` gains `portalPageSize: 25`, `portalDashboardItems: 5`, `agencyContactDays: 7` (display text only; the database holds the real 168 hours). `src/lib/observability/pii.ts` adds `ref` to the sensitive parameters.

**Critical test scenarios**:
- Happy path: agency adds 5 seats, public available count rises by 5, audit entry names the agency user and role, verifies **AC-6**, **AC-15**
- Failure case: decrease below confirmed plus held refused with live numbers; a decrease racing a hold, and racing a late payment, in two sessions never oversells, verifies **AC-7**, **AC-13**
- Auth/permission: another agency's departure and a departure on an own draft give `not_found`; admin, temporary password, and disabled agency get no rows; anon gets `42501`; direct table reads (incl. `agency_contacts`) return nothing; a non seat column change, an INSERT, and a DELETE by an agency are refused by the guard, verifies **AC-11**, **AC-12**
- Privacy: name and phone null for a cancelled booking, for a departure 169 hours ago, and in the `recent` view; present for a confirmed booking leaving tomorrow; email, nationality, and notes never returned; `ref` stripped from analytics addresses, verifies **AC-9**, **AC-10**, **AC-16**

## Build plan

One slice, one migration, tests first on the risky paths (RLS, the seat function, the guard), then up through every layer (tracer bullet, build plan "How to work").

1. **pgTAP first**: `070_agency_portal.test.sql` (each function's rows and columns per role: own agency, other agency, admin, anon `42501`, temporary password, disabled agency; draft trips excluded; the 168 hour window, the status rule, and the `recent` view; `invalid_view`; clamps; ordering ties; seat write success, the same value no op, every refusal code in order with its detail, the audit entry with actor and role; guard: non seat change, INSERT, DELETE by an agency refused, admin path unchanged; direct table reads, incl. `agency_contacts`, return nothing for an agency, admins still read contacts) and `071_agency_seats_race.test.sql` (decrease against a hold, and against a late `apply_payment_result`, in two sessions); add the five functions to `005`; rename the `030` label, satisfies **AC-9**, **AC-10**, **AC-11**, **AC-12**, **AC-13**
2. **Migration** `npx supabase migration new agency_portal`: the five functions, the guard change, the `agency_contacts_select` policy replaced by an admin only one, revokes and grants; `npm run db:reset`, `test:db`, `db lint`, `db:types`, satisfies **AC-6**, **AC-9**, **AC-10**, **AC-11**, **AC-12**, **AC-13**
3. **Data layer** `src/lib/portal/queries.ts` (typed calls to the five functions with the user's session client, the paging fallback) and `params.ts` (parse `view`, `when`, `trip`, `ref`, `departure`, `page`; drop invalid values; reference normalizer), with unit tests; `platform.ts` values; `ref` added to `pii.ts` sensitive parameters with a test, satisfies **AC-3**, **AC-4**, **AC-5**, **AC-8**, **AC-16**
4. **Logic** `src/lib/portal/labels.ts` (status labels) and `schemas.ts` (seat form Zod) with unit tests; extend `src/lib/db/errors.ts` with `departure_cancelled` and the floor detail, satisfies **AC-7**, **AC-8**, **AC-9**
5. **Server action** `setDepartureSeats` (`requireStaff({ role: "agency" })`, Zod, RPC, result mapping with `ok`/`fail`, caught unexpected errors to Sentry without data, revalidate), unit tests with the Supabase mock, satisfies **AC-6**, **AC-7**
6. **Portal frame**: `portal/layout.tsx` with `PortalFrame` (shared header, `PortalNav`) and `portal/not-found.tsx`; `/portal/profile` with the read only profile and contacts card from `api.agency_profile()` and the moved login form, satisfies **AC-1**, **AC-2**, **AC-10**
7. **Dashboard** `/portal`, satisfies **AC-3**
8. **Trips** `/portal/trips` and `/portal/trips/[id]` with `PortalSeatEditor`, paging, and the past view, satisfies **AC-4**, **AC-5**, **AC-6**, **AC-7**
9. **Bookings** `/portal/bookings` with the GET filter form, departure chip, paging, and the windowed contact cells, satisfies **AC-8**, **AC-9**
10. **Messages** in `messages/en.json` and `ar.json` (ICU plurals); check every page at 360, 390, 430 pixels and desktop in both languages in the browser pane, satisfies **AC-14**, **AC-16**
11. **End to end** `e2e/portal.spec.ts` on the `payment.spec.ts` helpers: brief tests 5 and 6, booking row with contact, admin redirect, in English and Arabic at 390 pixels, satisfies **AC-1**, **AC-6**, **AC-7**, **AC-9**, **AC-15**
12. **Docs**: `architecture.md` gains "Agency portal (position 07, spec 0007)"; `ui-registry.md` rows; build plan 07 and 02b rows; decision log entry for the lead name and phone and the contacts notes change, satisfies **AC-9**, **AC-10**

## Consequences

**Positive**:
- Agencies see live seats and control their allocation without asking our team; brief tests 5 and 6 become automated.
- No new table grant; the one policy change only narrows access, so admin and public access stay as proven by existing tests.
- One definer function per read keeps every column the agency sees in one reviewed place, and closes the existing notes exposure.

**Negative / tradeoffs**:
- Five more `api` definer functions to keep in pgTAP `005` and review at G2; each new portal column means changing a function, not just a query.
- Lead name and phone reach agencies, which opens direct contact the brief routes through our WhatsApp (owner accepted); a leaked agency login now exposes recent tourist phones. Reads of them are not audited.
- The 168 hour window is a constant in SQL with a mirrored config value for text; changing it needs a migration and a config edit together.
- "Total seats" is an absolute value: if an admin changes the allocation after the agency loaded the page, the agency's save overwrites it (rule 1 still holds, the audit log shows both). Accepted for the pilot.
- A `PAYMENT_PENDING` booking whose hold has expired is not counted as held (spec 0004 Q13 design), so an agency can cut below it; a late payment then refunds as `seats_unavailable`. Not a rule 1 break.
- `COMPLETED` is never set by anything yet, so confirmed bookings stay "Confirmed" after the trip until a later position adds completion.

**Neutral**:
- The dashboard loses the own login card; it moves to `/portal/profile`.
- The 02b position shrinks: its "private contacts (portal card)" item is done here.

## Follow-up

- [x] Add the 2026-10-14 owner decisions (agencies see lead name and phone on confirmed bookings until 7 days after departure, beyond brief §22 and §23; agency contacts notes become admin only) to the decision log when this spec is accepted.
- [ ] G2 security review covers the five functions, the guard change, the contact window, and that tourist contact reads are not audited.
- [x] Nothing moves a booking to `COMPLETED`; decide in position 11 (admin operations) or 10 whether and when it happens. (Spec 0009: the operations job, 24 hours after departure.)
- [x] Build plan: 02b row marks "Private contacts (portal card)" as moved to 07.
