# 0025. Optional activities and trip notes

**Date**: 2026-12-21
**Status**: Accepted, merged 2026-12-21 (PR #63, CI green) (owner, 2026-12-21: "also optional notes like the image provided for example",
with a screenshot of another site's itinerary: "Kayaking on the Nile (Optional) - 350 EGP", "Abu Simbel
visit (Optional) - 2000EGP", and highlighted boxes such as "single room extra supplement 3.5k egp")
**Branch**: `claude/date-prices-179788307423810` (PR #63, with spec 0024)
**Amends**: [spec 0003](0003-trips-media-publishing/) (the itinerary, the editor),
[spec 0008](0008-trip-comparison/) (the activities row)

## Summary

Agencies want two things the screenshot shows:

1. **Optional activities in the itinerary.** A step such as "Hot air balloon" is not part of the trip
   price: a traveler may add it on the day. A step can now be marked **Optional** and carry a price per
   person, shown beside it.
2. **Highlighted notes.** A few short points a tourist should see at once ("Bring a passport copy",
   "Single rooms on request"), shown in a highlighted box on the trip page.

Read with the assistant's assumptions (the owner asked to go ahead without more questions; the owner
can change any of these in review):

- **Optional activities are paid to the agency on the day**, in EGP, like extra costs: never online,
  never in the booking total, never in the card or "From" price (rule 2: nothing sold is invented; the
  online price stays the trip's or the date's).
- **No USD amounts and no "foreigners" prices.** Leal charges and shows EGP only (AGENTS.md); a cost
  only some travelers pay is an extra cost in EGP, which the trip page already shows before booking.
- **Notes are not a place for costs.** The editor says to put every cost in Extra costs, so it shows
  with the price. The database cannot tell a cost from a note; the contact rule still applies.

## Acceptance criteria

- **AC-1 (data)**:
  - An itinerary step may hold `optional: true` and, only then, `amount_piasters` (whole EGP, 1 to
    1,000,000). A step that is not optional holds no amount. Checked by the database
    (`trips_itinerary_optional`) and the editor's schema.
  - `trips.notes`: up to 5 notes, each 1 to 200 characters, no empty ones. Checked by the database
    (`trips_notes_items`) and the editor's schema. `anon` reads the column; the contact rule
    (`guard_trip_text`, `contact_in_text`) covers every note. Writers as for every trip field (admins,
    the trip's own agency). A note of only spaces or invisible characters is refused.
  - The trips audit gains `itinerary` and `notes` (an optional step's price is a public price).
- **AC-2 (trip page)**:
  - An optional step shows an "Optional" badge, and with a price "EGP 350 per person, paid on the
    day". It sits in the itinerary in the order the agency gave.
  - Notes show in one highlighted box ("Good to know") in the overview, before the itinerary, in the
    agency's order. No box without notes.
  - English and Arabic.
- **AC-3 (Compare)**: the activities row marks an optional step "(optional)".
- **AC-4 (editor)**: each itinerary step gets an "Optional activity" checkbox, and when checked a
  "Price per person (EGP, optional)" field. A "Notes" section lists up to 5 notes with add and remove,
  and its intro says costs go in Extra costs. Admin trip editor and the agency portal (they share it).
- **AC-5 (tests)**: pgTAP for both checks, the contact rule on notes, and anon's read; unit tests for
  the schema (optional and amount, notes); e2e: an agency's optional step and note on the trip page.

## Out of scope

- Booking or paying for an optional activity online, or counting it in any total.
- Prices in other currencies, prices that depend on nationality, per booking prices for an activity.
- Arabic versions of notes and steps (they render as the agency wrote them, `dir="auto"`).
