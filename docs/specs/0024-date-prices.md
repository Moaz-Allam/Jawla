# 0024. A price per date

**Date**: 2026-12-21
**Status**: Accepted, merged 2026-12-21 (PR #63, CI green) (owner, 2026-12-21: "I wanna add the option for agency to add a price per date
so different dates can have different prices", then the four answers below)
**Branch**: `claude/date-prices-179788307423810` (PR #63)
**Amends**: [spec 0004](0004-departures-holds-payment/) (departures, the hold's price snapshot),
[spec 0005](0005-discovery-pages-and-currency/) (card price, price filter and sort), [spec 0008](0008-trip-comparison/)
(the price row), [spec 0018](0018-seo-search-visibility.md) (the trip offer)

## Summary

A trip has one adult price (and an optional child price). Agencies want a holiday weekend to cost more
than a quiet Tuesday. This spec lets each date carry its own adult price and child price. A date with
no price of its own keeps following the trip's price, so changing the trip price still changes every
ordinary date at once.

Nothing already sold changes: a booking keeps the prices it was held at (rule 2 snapshot), whatever
happens to the date or the trip afterwards.

## Owner decisions (2026-12-21)

1. **Optional override** (recommended): the trip keeps its price; a date may set its own. A date
   without one follows the trip price, including later changes to it.
2. **"From" the lowest open date** (recommended): cards, the price filter and sort, Compare, and
   Google's offer use the prices of the dates on sale; "From" shows only when those prices differ.
3. **Price edits apply to new bookings only** (recommended): a date's price may change while people
   hold or have booked seats on it; they keep the price they got. Every change is audit logged.
4. **Process** (recommended): this spec, tests first on pricing, a fresh slice review and a fresh
   security review, then CI before merging.

## The price of a date (one rule, one place)

`private.date_prices(trip, departure)` is the only place the rule lives; every database reader calls it
(`src/lib/departures/prices.ts` `sellingPrices` mirrors it for screens that already hold the numbers).

- **Adult**: the date's `adult_price_piasters`, else the trip's `price_per_person_piasters`.
- **Child**: when the trip has no child price (`child_max_age` is null), children pay the adult price
  of the date. Otherwise the date's `child_price_piasters`, else the trip's child price.
- **Always** child ≤ adult for every scheduled date that has not left (AC-2).

## Acceptance criteria

- **AC-1 (columns)**: `departures.adult_price_piasters` and `departures.child_price_piasters`, both
  optional, each in whole pounds from EGP 1 to EGP 1,000,000 (the trip price's range). A child price
  on a date needs a trip with a child price (`no_child_price`). A trip that stops pricing children
  clears its upcoming scheduled dates' own child prices in the same write, so none comes back later.
  The two columns join the departures audit (`departure.updated` shows the old and new price).
- **AC-2 (no child above adult)**: a write that would leave a scheduled date that has not left with a
  child price above its adult price is refused, `date_price_conflict` with the date:
  - from the date: setting either price on it;
  - from the trip: changing the trip's adult price, child price, or child age while a date's prices
    would then conflict (for example a date at EGP 800 for adults when the trip's child price goes to
    EGP 900).
- **AC-3 (who and when)**: admins, and agencies on their own trips, set or clear a date's prices when
  adding dates (one price for every date added together) and when editing one date. Allowed while the
  date has holds or bookings; refused on a cancelled date or one that has left (as today).
- **AC-4 (the hold)**: `api.checkout_create_hold` snapshots the date's prices (the rule above) and the
  bookings guard checks the snapshot against the same rule (`invalid_snapshot` otherwise). Existing
  bookings and holds never change. A hold that a price edit raced (`invalid_snapshot`, or a deadlock
  between the two) is tried once more, at the new price.
- **AC-5 (public reads)**:
  - `api.trip_departures` returns each date's adult and child price beside its seats.
  - `api.trip_price_ranges()` (anon) returns, for every visible trip with dates on sale (scheduled,
    beyond the sales cutoff, with a free seat; the 60 earliest, as the trip page lists), the lowest
    and highest adult price among those dates. Nothing else. "Open date" below means such a date.
- **AC-6 (trip page)**:
  - The price beside the title and in the booking card is the lowest open date's adult price (and,
    among dates at that price, the lowest child price), with "From" when open dates' adult or child
    prices differ; with no open date, the trip price as today.
  - When open dates' prices differ, each date chip shows its adult price.
  - The total in the booking card uses the chosen date's prices; before a date is chosen, the lowest.
- **AC-7 (cards, filter, sort)**: a card's price is the lowest open date's adult price ("From" when
  prices differ), else the trip price. The price filter (EGP and `cur`), the price sorts, and the
  currency estimate use that same price.
- **AC-8 (Compare)**: the price row shows the same price as the card, "From" when prices differ.
- **AC-9 (Google)**: the trip's JSON-LD offer is an `AggregateOffer` with `lowPrice` and `highPrice`
  when open dates' prices differ, else an `Offer` at the single price. The rule that hides the offer
  when a mandatory cost is paid on site stays.
- **AC-10 (editors)**: the Departures panel (admin trip editor and the agency portal share it) gets
  optional "Price per adult (EGP)" and, for a trip with a child price, "Price per child (EGP)" when
  adding dates and when editing one date. Empty means "use the trip price". Each listed date shows
  its price, or "Trip price". English and Arabic.
- **AC-11 (tests)**:
  - pgTAP: ranges, the child rule, both conflict directions, edits with holds and bookings, refusals
    on cancelled and departed dates, the hold snapshot at a date price, a snapshot at the wrong price
    refused, the two reads, grants (pgTAP 005), audit.
  - Unit: the card price and "From", filter and sort on it, the picker total per date, the offer.
  - e2e: an agency sets a date price; a tourist sees "From", picks that date, and is held at its price.

## Review notes (2026-12-21)

Fresh slice and security reviews found no critical issue. Fixed: a separate `no_child_price` code
(the date editor's `invalid_child_price` text did not fit the database refusal), child prices cleared
with the trip's, a child price that differs between dates at one adult price reads as "From", chips
priced from open dates only, one retry of a raced hold, pgTAP for cross agency writes and a draft trip's
range, an e2e run by the agency in its portal with a hold at the date's price. Owner decision
2026-12-21 (kept as built): the cached trip page and cards read "From" from open dates, so a sold out
cheapest date can show its price for up to the cache hour (the picker reads live dates on open, and the
checkout charges the date's own price); not "all upcoming dates" (a sold out price could show for days)
and not a refresh on every booking (Vercel CPU). Found at merge: Vercel builds a pull request, and
`main` right after a merge, against the production database before the migration is applied, so the
listing falls back to trip prices while `api.trip_price_ranges` is missing (PGRST202, alerted).

## Out of scope

- Per date fees paid on site, child age, or cancellation terms.
- Price rules (weekends, seasons), bulk editing of many dates' prices, strike through "was" prices
  (rule 2: no artificial urgency).
- Showing a date's price in emails or on the booking page: they already show the booking's snapshot.
