# 0007 rationale: agency portal

Build spec: [index.md](index.md).

## Context

Brief §B and §23 ask for a very small agency portal: log in, see the profile, published trips, departure dates, allocated inventory, change unsold seats, and see bookings with their quantities and status, with no more customer data than needed. Brief §11 and tests 5 and 6 make the seat control a correctness feature: an agency may raise seats freely, may lower them only down to confirmed plus held, and the backend must enforce it.

What exists today (position 01 to 06a): the agency login and an empty portal shell with the own login card; the agency reads its own `agencies` row and `agency_contacts` row through RLS. It reads nothing else. `trips`, `departures`, `bookings`, and `booking_travelers` have admin only policies. `bookings` and `booking_travelers` are granted to `authenticated` as whole rows, so column grants cannot separate admins from agencies (both are `authenticated`). `private.guard_departures` refuses every change by a non admin caller. `private.departure_seat_counts` is the one place seats are counted (rule 1), and checkout locks the departure row before it counts.

Forces: rule 1 (never oversell) under concurrent holds; rule 3 (agency sees only its own data and minimal tourist data); rule 7 (seat changes audited); the build plan rule that each position earns its own write path; a launch on 2026-10-21 that wants thin positions.

## Options considered

### Option 1: `api` security definer functions (chosen)

Five functions in the exposed `api` schema: four reads that return exact columns for `my_agency_id()`, one write that locks the departure, checks the floor, and updates seats; the guard admits that one change.

**Pros**: column precision without touching grants; every agency visible column sits in five reviewed functions; same pattern as `api.admin_trip_departures` and `api.trip_departures`; direct table access stays closed, so a bug in a page cannot widen access.
**Cons**: more definer code to review; each new field means a function change and a migration.

### Option 2: RLS policies on the base tables

Add `agency_id = my_agency_id()` select policies on trips, departures, bookings, travelers, plus an update policy with a column grant on `allocated_seats`.

**Pros**: plain Supabase pattern; queries written in TypeScript like admin pages.
**Cons**: `bookings` is granted whole to `authenticated`, so an agency policy would expose `lead_email`, nationality, `client_hash`, and `analytics_id`; fixing that means revoking and regranting columns that admin pages rely on. The 7 day contact window cannot be expressed by row policy on a column. Widest blast radius of the three.

### Option 3: `security_invoker` views over the tables plus RLS

Views that select only safe columns, with agency policies on the tables beneath.

**Pros**: column control in the view; RLS still applies.
**Cons**: still needs the agency policies of Option 2 on the base tables (so direct table reads open up too); two layers to keep in sync; the windowed contact still needs a `case` in the view and the base policy still exposes the raw column.

## Rationale

The deciding force is rule 3 against how grants already work: admins and agencies share the `authenticated` role, and `bookings` is granted to it whole. Any RLS based option has to reopen those grants or accept that an agency could select `lead_email` straight from the table. Definer functions keep the tables exactly as proven by pgTAP today and put the agency's view in five places a reviewer can read in one sitting. The seat write as a function also gives a clean place to read confirmed and held under the same lock and return them in the refusal, which the brief's error guidance ("Only 2 seats are still available") and the owner's "show the live floor" choice need.

The guard change is kept as a second line: even though RLS blocks a direct agency `update`, the guard still checks ownership, status, time, and that only `allocated_seats` moves, so a future policy mistake cannot let an agency move dates or cancel.

## Owner answers (2026-10-14, asked in chat)

Separate pages with a nav bar; trips published and unpublished (drafts hidden); seats only, up or down; booking rows only for bookings ever confirmed, holds as counts; **lead traveler name and phone shown** (beyond brief §22 and §23) for confirmed bookings until 7 days after departure, phone as plain text; dashboard with next 5 departures and 5 recent bookings; read only profile and contacts card (pulled from 02b); upcoming departures by default, past and cancelled on a toggle; seat changes allowed until departure (also inside the 24 hour sales cutoff) and on unpublished trips; bookings filtered by trip, upcoming or past, reference, 25 per page; same seat limits as admins; definer functions; trip rows with title, status, destination, price, next date; no agency email; no new schema; stale save refused with the live floor; departed or cancelled refused with a clear message; agency logins only (admins go to `/admin`); "Total seats" field with steppers; no analytics events; no References section.

## Calls made without asking

- **A fifth tab `/portal/profile` ("Agency")** for the profile, contacts, and login card, instead of stacking them under the dashboard. Keeps the dashboard to the brief's three items. Runner up: profile card at the bottom of the dashboard.
- **Internal contact notes hidden** from the agency even though RLS lets it read them: they are our team's notes about the agency. Runner up: show them.
- **No money on any portal page** (prices only as the trip's listed price on the trips page; no booking totals): settlement and payouts are position 11 and the brief says no financial reporting. Runner up: show each booking's total.
- **`recent` view on `api.agency_bookings`** for the dashboard instead of a fifth function. Runner up: a separate dashboard function.
- **Booking count per departure** counts only bookings ever confirmed, so the link's number matches the list it opens.
- **The refusal for a foreign or missing departure is one message** ("no longer available"), so an agency cannot probe other agencies' ids.
- **Reference search accepts the code with or without `BK-`, any case, exact match only** (no partial search over references).
- **Stacked cards below 640 pixels** for both tables, matching how the public pages handle phones.
- **Both departure views paged at 25** (changed at the cross check: a daily trip passes 100 upcoming departures).
- **No rate limit** on portal reads or the seat write: callers are signed in agency logins only.

## Cross check (2026-10-14, Sonnet, read only)

Verified against the code: `my_agency_id()` is null for temporary password, disabled agency, and admin; `caller_kind()` inside the guard is `user` when the definer function runs (`auth.uid()` survives); the audit trigger records the agency user with role `agency`; pgTAP `030` passes untouched; lock order holds (`apply_payment_result` and `checkout_create_hold` take the departure lock last); `departure_cancelled` is a new code.

Found 17 completeness gaps and 8 soundness points; the owner chose "apply all recommended fixes". Applied: `requireStaff({ role: "agency" })` (the spec named a helper that does not exist); a paging fallback for the empty page past the end; upcoming departures paged; draft trips excluded in every function and the write; the seat function's check order, `clock_timestamp()`, null seats, and the same value no op; the guard's UPDATE only branch with a `to_jsonb` comparison and a non null agency; `p_departure_id` for the bookings chip (and `when` ignored with it); the seat field never limited to the floor; caught unexpected errors and mapped access codes with `ok`/`fail`; the real profile columns (`tagline`, no `title`); 404 from `agency_trips` with a portal layout and not found page; **a new `api.agency_profile()` and an admin only `agency_contacts` select, because the agency could already read our internal notes through the Data API**; `ref` stripped from analytics; a second race (decrease against a late payment); tie orders; a malformed reference counts as no match; child price shown with its age; null contacts in the `recent` view; anon `42501`; the 168 hour window; e2e fixtures from the payment helpers; bookings filtered on `bookings.agency_id`. Accepted and written into Consequences: the lost update when an admin edits after the agency loaded the page, and an expired `PAYMENT_PENDING` not counting as held (spec 0004 design).

## Evidence: existing state read for this design (2026-10-14)

- `supabase/migrations/20261009073904_departures.sql`: `guard_departures` refuses `caller_kind() = 'user'`; `update_departure` is invoker; `admin_trip_departures` returns rows only for admins.
- `supabase/migrations/20261009091650_checkout_holds.sql`: `bookings` and `booking_travelers` granted to `authenticated` whole with admin only select policies; `lead_phone` on bookings; lead name is traveler `position = 1`; seats counted from booking rows.
- `supabase/migrations/20261007081036_staff_auth.sql`: `agencies_select` lets an agency read its own row; `caller_kind()` returns `user` for any non admin login.
- `supabase/migrations/20261008143529_trips_catalog.sql`: `agency_contacts_select` lets an agency read its own contacts.
- `src/app/[locale]/(staff)/portal/page.tsx`: shell with the own login card; `src/lib/auth/access.ts` already routes admins away from the portal.
