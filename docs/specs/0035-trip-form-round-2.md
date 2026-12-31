# 0035. Trip form, second round: several cities, the agency's own words, required activities

**Date**: 2026-12-31
**Status**: Proposed (owner, "Creating a trip comments.docx", 2026-12-31 05:32 UTC; decisions the same
morning, 05:38 UTC). Not merged.
**Branch**: `claude/trip-form-round-2`
**Amends**: [spec 0031](0031-standard-trip-listing.md) (the standard trip form, page and photos),
[spec 0034](0034-trip-form-and-add-ons.md) (typed activities, add-ons),
[spec 0033](0033-custom-trips/) (offer photos only)
**Migration**: `20261231160000_trip_form_round_2` (after every live migration)

## Summary

The owner sent eight comments on the agency trip form, one per question, with screenshots:

1. "Which city does it leave from?" becomes checkboxes: a trip may leave from several cities (for
   example the agency books the train or flight from Cairo, or meets travelers in Aswan).
2. "Where do they sleep?" gets "Other, please specify".
3. The plan's place picker gets "Other, please specify".
4. "What do travelers do here?" becomes a text entry: a short description of each activity, not ticks.
5. Each activity's price: is it in the trip price? If not, do Egyptians pay what everyone else pays:
   one price, or a price for each.
6. "Entry ticket" (in the price, free, at the gate) is no longer asked: an entry ticket is one of the
   activities, priced like the others.
7. "The trip is mainly about this place" is no longer asked.
8. Each priced activity says whether it is optional.

And two more, with the answers to the questions: "Leal does not have to check anything", and remove the
rule that a photo must be wider than it is tall.

## Owner decisions (2026-12-31)

| # | Question | Decision |
| --- | --- | --- |
| 1 | Several cities | Each traveler picks their city at checkout, for the same price. Each city has its own meeting point. The title says "From Cairo or Aswan" |
| 2, 3 | Other, please specify | A typed name for the stay and for a place, with the same rules as typed activities. A typed place has only typed activities |
| 4 | Activities as text | The agency types each activity's name and a short description; both pages show them as typed. Old ticked activities stay on old drafts and can be removed |
| 5 | The price flow | In the trip price, or extra; if extra, one price or a price for Egyptians and one for everyone else |
| 6, 8 | Tickets and optional activities | No entry ticket question; a priced activity is optional (travelers tick it at checkout) or not (every booking buys it for each traveler, online, at their nationality's price). A draft's ticket paid at the gate becomes such an activity |
| 7 | Main place | Not asked; the plan's first place leads the title and the first photo |
| — | Checks | No Leal review of the agency's own words. The contact rule (no phone number, email or link) stays, in the form and in the database |
| — | Photos | Any shape. The 1280 pixel width rule stays |
| — | Custom trip offers | Unchanged: one city, the list activities, the entry ticket, the main place and one agreed price |

## How it works

- Answers (`answers.ts`): public trips have `cities` and `meetingPoints`; offers keep `city` and
  `meetingPoint`. `stay: "other"` with `stayOther`; a stop with `place: "other"` and `placeName`;
  typed activities have `about`; a priced activity (typed or listed) has `optional` and `samePrice`.
- Older answers (`upgrade.ts`): read in today's questions on load and before every page is written,
  and nothing in the database is rewritten until the agency saves or publishes. One city and meeting
  point become the first of a list, `main` drops out, a ticket paid at the gate becomes a required
  "Entry ticket" activity (an included or free ticket is no longer said), and an older priced activity
  is optional, as it was.
- Page (`compose.ts`): typed places and stays read as typed; each typed activity's description follows
  its stop; a required activity reads "for every traveler" and "added to every booking"; the trip page's
  price block links to it, so the price shown is never less than what every booking pays (rule 2).
- Database: `private.trip_answers_missing` takes either form of the city and the meeting point;
  `private.trip_add_ons` returns `required`; `api.checkout_set_add_ons` always buys the required ones and
  takes `p_city`; `bookings.departure_city` is set only by that function on a hold, and payment needs
  the city (when there are several) and every required activity (`private.guard_booking_departure`).
  The agency sees the city in `api.agency_bookings`; the booking page and the confirmation email show it.
- Review: `public.trip_typed_activities` and its guard are dropped (empty on live); the trips guard keeps
  the lengths and the contact rule for every text the agency writes (`private.guard_trip_own_words`).
  Admin → Photo check no longer lists typed activities.
- Photos: `private.guard_trip_photo_check` and `api.add_custom_offer_photo` lose the landscape rule, and
  `custom_offer_media_size` allows upright photos. `private.trip_photo_subject` (mirrored by
  `photoSubject`) honours a main place only on an offer (answers with a date).

## Tests

- Vitest: `upgrade.test.ts` (older drafts, several cities, typed places and stays, the contact rule),
  `standard.test.ts`, `photos.test.ts`, `add-ons.test.ts` (required add-ons in the live total), the
  trip grader over random forms in today's shape.
- pgTAP: `208_trip_form_round_2` (cities, required add-ons, the city guard, the own words guard, photos,
  the agency's view); 195, 196, 200 and 207 follow the changes.
- e2e: `trip-form.spec.ts` types its activities and makes the entry ticket a required activity.

## Gap 3: the shown price counts required activities (owner, 2026-12-31: "1")

Trip cards, search (price filter, price sort, the price slider's bounds) and the Google offer show the
trip's price plus every activity every traveler pays for, at its lower (Egyptian) price. When some
travelers pay more for those activities, the card reads "From" and the Google offer is an
AggregateOffer whose high price uses their higher prices. The trip page's own price block is
unchanged: it shows the trip's price with the line "+ activities every traveler pays for when
booking". (`requiredPerTraveler` in `src/lib/bookings/add-ons.ts`.)
