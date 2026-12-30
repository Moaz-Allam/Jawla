# 0030. Activities (database)

**Date**: 2026-12-27
**Status**: In Progress (owner, voice call 2026-12-27: "start working on the database. Do not work on the UI";
"adopt the same model of GetYourGuide" and Tripadvisor and Trip.com; the four choices below "keep them")
**Branch**: `claude/activities-db-2` (rebased from `claude/activities-db`)
**Migration**: `supabase/migrations/20261231150000_activities.sql` (was `20261227150000_activities.sql`)
**Amends**: [spec 0004](0004-departures-holds-payment/index.md) (sales cutoff and free cancellation per
booking), [spec 0024](0024-date-prices.md) (price rule gains the option's price)
**Research**: Claude Doc "Leal activities: how GetYourGuide, Tripadvisor and Trip.com set them up"
(owner's account, 2026-12-27), every claim cited to the sites' own pages.

## Rebased 2026-12-30

The owner asked to fix the branch so it can merge cleanly. `claude/activities-db-2` starts from `main` with
specs 0031 (standard trips), 0032 (promo codes), and 0033 (custom trips) in it. The migration is renamed to run
after every migration on `main` and after the unmerged `20261231130000_custom_trip_emails` and
`20261231140000_trip_form_add_ons`. Every function it replaces starts from `main`'s current body; none of them
had changed on `main` since `20261221120000_date_prices`, so the spec 0030 changes apply as they were. Three
things follow `main`:

- `trips_audit` and `departures_audit` keep the `leal.custom_trip` condition of `20261231120000_custom_trip_bookings`
  (they add `kind`, `activity_type`, `difficulty`, and `option_id` to the audited columns, as before).
- `activity_options` gets the private trip guard (`activity_options_a_private`), like every other table that
  hangs on a trip. A private trip is never an activity, so this only keeps the custom trip flag from opening options.
- The test lets the database pick a new trip's id (spec 0033 `private.assign_trip_id`).

Open with spec 0031, for the owner before the UI follow up: an agency writes `kind`, `activity_type`,
`difficulty`, and its options (titles and details in English and Arabic) directly, not through the standard
form. The values are closed lists except the option texts, which pass the contact rule but are the agency's own
words on the page.

## Summary

One-day activities (hiking, kayaking, snorkeling...) sold the way GetYourGuide and Viator (Tripadvisor's
booking side) sell them: an activity is a trip with `kind = 'activity'`, and it is booked through
**options**, each a variation with its own price, start times, seats, guide languages, meeting point or
pickup, booking cutoff, and cancellation rule. Bookings, payments, refunds, and settlements are
unchanged: a booking still holds one departure (now an option's start time) and snapshots its prices and
its free cancellation hours, so the existing refund rule (100% before, 0% after) applies per booking.
Regular trips keep 24 hours for both the sales cutoff and free cancellation.

This spec covers the database only. App code (data layer, server actions, routes, sitemap, JSON-LD,
emails, UI) is listed under Follow up and is not built here.

## Owner decisions (2026-12-27)

1. Cancellation rules an agency picks per option: Flexible (full refund up to 24 hours before),
   Moderate (48 hours), Strict (7 days). Full refund before, nothing after. No "no refunds" rule.
2. Booking cutoff: 24 hours unless the option sets its own; GetYourGuide's model lets an agency take
   bookings later. Leal allows 30 minutes to 24 hours (GetYourGuide allows 0 to 10 hours; Leal keeps 30
   minutes so a 10 minute hold and payment fit before the start).
3. Kinds: hiking, kayaking, snorkeling, diving, desert safari, horse or camel riding, cycling, boat
   trip, workshop or class, other.
4. Difficulty: easy, moderate, hard, or empty.

## Acceptance criteria

- **AC-1 (activity fields)**: `trips.kind` is `trip` (default) or `activity`. `activity_type` and
  `difficulty` exist only on activities. An activity is never stored in days and nights. A published
  activity has a kind and an hour duration (`trips_activity_complete`) and at least one option
  (`activity_needs_option`). `anon` reads the three new columns.
- **AC-2 (kind is fixed)**: the kind changes only while the trip was never published and has no dates
  and no options (`kind_locked`).
- **AC-3 (options)**: `public.activity_options`, 1 to 8 per activity (`too_many_options`). Fields: title
  and details in English and Arabic, position, duration in minutes, adult and child price, `meeting`
  (`meeting_point` or `pickup`, never both), guide languages (two letter codes, at most 10, each once),
  `booking_cutoff_minutes` (30 to 1440, empty = 24 hours), `cancellation_policy`
  (`flexible`, `moderate`, `strict`; default `flexible`). Options exist only on activities
  (`not_an_activity`); a child price needs a trip with a child price (`no_child_price`), never above the
  adult price; the contact rule covers the four texts (`contact_in_text`).
- **AC-4 (who sees and writes options)**: as `trip_media`: `anon` reads the options of a trip it can
  read, every column but `created_by`; admins read and write all; an agency login reads and writes its own trips' options (RLS and the
  guard). An option with dates is never deleted (`option_has_dates`); a published activity keeps at least
  one option. A draft's options go with it when its agency deletes it. Changes are audited
  (`activity_option.*`).
- **AC-5 (start times)**: every date of an activity belongs to one of its options (`option_required`); a
  trip's dates have none. The option never changes. Two scheduled dates of one option never share a
  time, but two options may start at the same time. `create_departures` takes up to 8 start times for
  every date in one call (`p_more_times`) and the option (`p_option_id`); 30 dates at most as before.
- **AC-6 (prices)**: a date sells at its own price, else its option's, else the trip's
  (`private.date_prices`, the one place the rule lives). A trip that stops pricing children drops its
  options' child prices, as its dates'. Children never pay more than adults on any
  scheduled date that has not left: an option price change that would break that is refused
  (`date_price_conflict`).
- **AC-7 (cutoff)**: online sales of a date close `booking_cutoff_minutes` before it starts when its
  option sets one, else after the app's cutoff (24 hours). `api.trip_departures`,
  `api.trips_next_departures`, `api.trip_price_ranges`, and `api.checkout_create_hold` apply the same
  rule (`private.departure_sales_close`). `api.trip_departures` and `api.admin_trip_departures` also
  return each date's option; an activity's page lists up to 400 open dates (a trip's 60), and the price
  range reads the 60 earliest open dates of each option.
- **AC-8 (free cancellation)**: a hold on an option's date snapshots the option's hours (24, 48, 168) in
  `bookings.free_cancellation_hours`; other holds keep the app's 24 hours. Later changes to the option
  never change a booking.

## Left out (see the research doc)

Other age bands (infant, youth, senior, student) and per group or per vehicle pricing change how every
total, payment, and refund is computed (rule 2, rule 5); private tours are usually priced per group;
opening hours entry; pickup lists and earlier pickup times; partial refunds and "no refunds"; manual
confirmation (rule 8 confirms only on a verified payment).

## Follow up (not in this spec)

Trip and portal editors and their zod schemas for kind, options, and
start times; trip page data (options, languages, policy text per option instead of
`platform.freeCancellationHoursBeforeDeparture`); `/activities` listing and filters, sitemap, JSON-LD;
checkout reads the option's title in emails and My bookings; `salesCloseBefore` in
`src/lib/departures/time.ts`; e2e in English and Arabic.

## Tests

pgTAP `194_activities`; `020_trips_access` (anon columns), `022_trips_audit` (the audited `kind`), and
`030_departures` (the new `create_departures` signature) updated. `database.types.ts` regenerated on the rebase.
