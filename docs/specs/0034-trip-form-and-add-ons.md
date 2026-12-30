# 0034. Trip form changes and add-ons priced by nationality

**Date**: 2026-12-30
**Status**: Accepted, merged 2026-12-30 (PR #95, CI green, migration live) (owner, voice call 2026-12-30;
decisions on the same call, in the Claude Doc "Leal trip form changes: plan and questions")
**Branch**: `claude/trip-form-activity-prices`
**Amends**: [spec 0031](0031-standard-trip-listing.md) (the standard trip form and page),
[spec 0024](0024-date-prices.md) (date prices on drafts), [spec 0025](0025-optional-activities-and-notes.md)
(an activity's cost), [spec 0032](0032-promo-codes.md) (the subtotal the code takes its percent of),
[spec 0004](0004-departures-holds-payment/index.md) (the hold's total)
**Migration**: `20261231140000_trip_form_add_ons` (after every live migration and after slice D's
`20261231130000_custom_trip_emails`)

## Summary

The owner asked for seven changes to the agency trip form (voice call, 2026-12-30, 16:17 to 16:20 UTC):

1. Remove "how long is the way here from the stop before".
2. Let an agency type an activity that is not in the lists.
3. Give each activity an optional cost with two prices, for Egyptians and for everyone else, shown in
   bold on the trip page.
4. Travelers pick none, some or all of the priced activities, and the prices add to the total.
5. Nationality decides which price applies.
6. "How do travelers join" becomes two checkboxes: the meeting point, a pickup from their hotel, or both.
7. The price per departure date sits in the form's Pricing step.

Nothing already stored changes. Old drafts open in the new form and keep their plan; live trips,
bookings, payments and settlements read the same. A page written before this spec has no add-ons, so
it sells exactly as before until the agency publishes again.

## Owner decisions (2026-12-30)

| # | Question | Decision |
| --- | --- | --- |
| 1 | Travel time | Off the public trip form; kept for custom trip offers (spec 0033 city moves). Old drafts keep the field when read |
| 2 | Typed activities | Up to 3 per stop, 2 to 60 characters, no contact details; shown on the page only once a Leal admin approved the words for that trip |
| 3 | Two prices | Optional; the Egyptian price and the price for everyone else. Shown in bold on the trip page and at checkout |
| 4 | Paying for them | Online, with the booking (add-ons), not on the day |
| 5 | Mixed groups | Each traveler pays the price for their own nationality |
| 6 | No nationality | The checkout asks before it shows a total |
| 7 | A wrong nationality | The agency may check ID on the day and charge the difference (Terms 10.2, "Yes for 6") |
| 8 | Both ways to join | The traveler picks at checkout and names the hotel for a pickup |
| 9 | Date prices | In the Pricing step, on drafts too; the dates are created when the trip goes live |
| 10 | Custom trips | No nationality prices and no add-ons on offers: an offer keeps one agreed total |
| 11 | Names | `typed` for agencies' own activities (`own` is spec 0033's) |

## Acceptance criteria

- **AC-1 (travel time)**: the public form never asks the travel time and the page shows no clock
  times from it; a custom trip offer asks it as before. `answers.stops[].travel` stays in the schema,
  so a draft that has it opens with its whole plan; `withoutUnasked` drops it from public answers.
- **AC-2 (typed activities)**: `answers.stops[].typed` holds at most 3 `{text, cost?, egp?, foreignEgp?}`
  per stop; the text is normalized (`typedText`) and refused with contact details. Submitting asks Leal
  to check each new text (`public.trip_typed_activities`, pending); an admin approves or declines on
  Admin → Photo check. A trip goes live only when every typed text is approved
  (`typed_activity_unchecked`, and the trips guard `private.guard_trip_typed` refuses live answers
  with unapproved words); a decline sends the draft back to the agency (`typed_activity_declined`).
  Offers take no typed activities.
- **AC-3 (two prices)**: an activity with an extra cost carries `egp` (Egyptians) and optional
  `foreignEgp` (everyone else; the same as `egp` when blank). The page shows both in bold; an offer
  keeps one price.
- **AC-4 (add-ons)**: a public trip's page lists `addOns` (`"<stop>:<code>"` or `"<stop>:typed_<n>"`,
  words, both prices). Old pages have none. `private.trip_add_ons` reads them from the live page and
  answers; at checkout the traveler ticks any of them, and `api.checkout_set_add_ons` prices them in
  the database (rule 2), refusing keys the trip does not sell (`add_on_unknown`, `too_many_add_ons`).
  The booking keeps a snapshot (`add_ons` with both prices, `add_ons_egyptians`, `add_ons_others`,
  `add_ons_piasters`); the total, the promo discount (Leal pays it) and the settlement gross include
  them through `private.booking_subtotal`.
- **AC-5 (nationality)**: each traveler's nationality is kept on `booking_travelers.nationality`
  (the lead's is `lead_nationality`). An add-on with two prices needs every traveler's nationality
  (`nationality_required`); one that costs everyone the same does not. The checkout shows no total
  until each is chosen. Payment does not start if a price or a nationality changed after the add-ons
  were priced (`add_ons_changed`).
- **AC-6 (joining)**: `answers.join` takes `both`. Such a trip needs the meeting point too, and each
  booking picks at checkout (`pickup_choice_required`), naming the hotel for a pickup
  (`invalid_hotel_name`, 2 to 80 characters). The hotel is erased with an abandoned checkout's other
  details (spec 0004).
- **AC-7 (agencies see it)**: `api.agency_bookings` returns the add-ons (words only), how the
  booking joins, and the hotel inside the contact window of the lead's phone (spec 0007 AC-9). The
  portal's bookings list shows them; the booking page and the confirmation email list the add-ons
  and the hotel pickup.
- **AC-8 (date prices)**: the Pricing step plans dates with an optional adult and child price on a
  draft (`answers.dates`, at most 30, unique); they become departures when the trip goes live, and the
  draft forgets them. A live trip shows the departures panel there instead.
- **AC-9 (Terms)**: Terms v1.5 adds section 10.2 in English and Arabic: add-ons are chosen and paid
  with the booking, each traveler pays the price for their nationality, the agency may check ID on the
  day and charge the difference, and a refund includes the add-ons.

## Tests

pgTAP `207_trip_form_add_ons` (what a trip sells, pricing a mixed group, a missing nationality, the
snapshot guard, promo codes over add-ons, settlement gross, moved prices, the pickup choice, erasing
the hotel, typed activity approvals, the agency view); Vitest for the form answers, questions, page
composition and times, `add-ons.ts`, the checkout action and order summary, and the Terms.

## Merging

- Slice D of spec 0033 (`feat/custom-trips-tell`, migration `20261231130000_custom_trip_emails`) also
  replaces `private.guard_bookings`. Whichever merges second ports the other's change to that function.
- Merging applies the migration to the live database: new columns with defaults, a new table, and
  replaced functions (`guard_bookings`, `booking_subtotal`, `checkout_save_details`,
  `agency_bookings`, `trip_answers_missing`). No stored row changes.
