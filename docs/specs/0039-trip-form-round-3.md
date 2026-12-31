# 0039. Trip form round 3: the plan by days, no length of stay, prices in dollars or euros

**Date**: 2026-12-31
**Status**: Built on `claude/trip-form-round-3`, not merged
**Extends**: [spec 0035](0035-trip-form-round-2.md), [spec 0034](0034-trip-form-and-add-ons.md), [spec 0038](0038-trip-chat-helper.md)
**Migration**: `20261231170000_trip_form_round_3`

## Summary

The owner's "Comments upload" (2026-12-31), four edits, each with the suggestion the owner okayed ("Build all 4"):

| # | Owner's words | Built |
| --- | --- | --- |
| 1 | "Instead of choosing the activities and then relate them to the days, it should be vice versa. Choosing the days and what activities by order in these days." | An overnight trip's plan shows Day 1, Day 2 and so on. The agency picks the day, then taps its places, in order; each place keeps its activities, which move up and down. Arrows move a place within its day, and past its first or last place to the day before or after. A day trip keeps one list. The answers keep each stop's `day`; an older draft's place with no day still asks it. |
| 2 | "Remove that question of how long you will stay there" | A public trip no longer asks it, nor shows a length per stop on the page, the "time used" line, or a day too full of stays (the drive is still checked). An offer for a custom trip keeps it: its plan runs on a clock with travel times. The trip chat no longer reads or asks it. |
| 3 | "Add option of choosing the currency since some places deal in dollars or euros" | Each activity price box has EGP, USD or EUR (`currency`, `foreignCurrency`). Cards are still charged in Egyptian pounds: the price is converted at the stored rate (`fx_rates`, until now display only) when the traveler chooses it on the hold, whole pounds rounded half up, from rates at most 3 days old, and the booking keeps those pounds. Without a current rate it cannot be bought until there is one (`rate_unavailable`). The trip page and the checkout show "USD 60 (about EGP 3,000 today)"; cards, search and the Google offer count it in pounds. The trip's own price stays in EGP; an offer's prices stay in EGP. The chat takes "60 USD", "$60", "50 يورو". Terms v1.6 adds a paragraph to 10.2. |
| 4 | "Where is that part that we know whether the activity is optional or not, it should be directly after choosing the activity name" | Right after the name and description: can travelers choose it? One they choose is paid extra, then its price questions. One every traveler has asks whether it is in the trip price or paid extra. An activity in the trip price from before reads as one every traveler has. |

## Decisions

- The booking compares its add-ons with the trip's by the prices the agency wrote (amount and currency), not by today's pounds, so a rate that moves between the hold and the payment changes nothing (`private.add_ons_match`). Bookings from before keep their pounds.
- Two prices in two currencies are two prices, so each traveler's nationality is needed, though they may be the same pounds today.
- A price past one million pounds after conversion is no price, as the integer columns require.
