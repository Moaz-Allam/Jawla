# 0031. One standard trip listing

**Date**: 2026-12-28
**Status**: Accepted (owner 2026-12-28: "Go with all four", the recommended answers below, and the `main`
freeze lifted for this spec; PR #80)
**Research**: [2026-12-28-trip-page-competitors.md](../research/2026-12-28-trip-page-competitors.md)
**Grader**: `scripts/trip-grader/` (`npx vitest run scripts/trip-grader`)
**Migration**: `20261228100000_standard_trips.sql`, tests `195_standard_trips.test.sql`; review fixes
`20261228120000_standard_trips_review_fixes.sql`, tests `196_standard_trips_review_fixes.test.sql`
**Amends**: spec 0003 (trip fields, the editor, publishing), spec 0008 (comparison rows), spec 0025 (notes),
agency self service (2026-12-11: free text, publishing at once, unlimited seats on new trips)

Written as 0030; renumbered because the unmerged branch `claude/activities-db` already uses 0030.

## Summary

Trips go live half empty and each one looks different, because agencies write free text and only 6 things
are needed to publish. This spec replaces the long form with a closed one. The agency answers short
questions by picking, counting, and timing. Leal writes the sentences, in English and Arabic, so every
trip page has the same parts in the same order and the same tone. Photos go into named boxes that say what
each picture must show.

## The trip page, always in this order

1. Photos: travelers at the main place first.
2. Title: `From <city>: <two main places>, and <main activity>`.
3. One sentence, then the facts: hours with start and return, group size, guide languages, meeting, ages,
   how hard it is, free cancellation.
4. Highlights: 3 to 5, each starts with a verb.
5. The plan: each stop with its time, minutes, what travelers do, whether the entry ticket is in the price,
   and paid extras with their price.
6. Included, in phrases.
7. Not included, in phrases, with prices.
8. What to bring.
9. Good for, who should not come, what is not allowed, good to know.
10. Meeting point with map, and where the trip ends.
11. Cancellation, agency, and reviews: as today.

## Phrases, not words

| Agency picks | The page says |
|---|---|
| Minibus, air conditioned, from Cairo | Return transport from Cairo by air conditioned minibus |
| Ticket in the price, at two stops | Entry tickets and permits for Wadi El Rayan and Magic Lake |
| Dinner, in the price, Bedouin, at Magic Lake | Bedouin camp dinner at Magic Lake |
| Sandboarding, in the price, equipment too | Sandboarding at Magic Lake, boards included |
| Campfire, in the price | Campfire with Bedouin tea and marshmallows at Magic Lake |
| Photographer: yes | Photos of your group by our photographer |
| Horse riding, extra, EGP 200 (sample price) | Horse riding at Magic Lake, if you want it: EGP 200 |
| Lunch: not in the price | Lunch: bring or buy your own |

The activities are the ones on the Magic Lake flyers. Prices, the vehicle, and the ticket stops above are samples.

## The form

Nine steps, then a check page that shows the finished trip. 32 questions and the photo boxes, 10 of the
questions asked only when an earlier answer needs them. Every answer is saved as it is given, so an agency can stop and come back.

| Step | Asks | Follow ups |
|---|---|---|
| The trip | Where to, from which city, same day or overnight, leaving and return time | Overnight: how many nights, where they sleep |
| Group | Largest group (2 to 60), smallest group | The form says what happens below the smallest: a full refund or another date |
| Guide and fitness | Languages, youngest age, how hard, who it is good for, who should not come | |
| The plan | Each stop: place, the way there from the stop before, how long they stay, activities, ticket. Shopping stops | Each activity that is not free: is it in the price; if not, its price |
| Getting there | Meeting point or hotel pickup, vehicle, air conditioning, drive time | Meeting point: which one, and the pin |
| What the price covers | Each meal yes or no, drinks, photos | Meal yes: which kind and where. Activity with equipment: is it in the price; if rented, the price of each item |
| Before they come | What to bring (already ticked from the plan, ID locked on), what is not allowed | |
| Price | Adult price | Takes children: do they pay less, how much, up to which age |
| Photos | One box per picture | Food, vehicle, and bed boxes only when the trip has them |

- Each question has one short line saying why it is asked, when that is not obvious.
- **Every length is asked in hours and minutes** (the drive, the way between stops, the stay at a stop; owner,
  2026-12-28). One control, one number of minutes behind it; 150 typed as minutes becomes 2 hours 30.
- **No room for additions.** There is no free text. "Not in the list" sends the missing place, meeting point,
  or activity to Leal; an admin adds it once, in both languages, and every agency can use it.
- **Clashes are refused** with the reason: stops, the way between them, and the drive longer than the trip or
  than one day of it; a day without a stop; a meal at a place that is not on the plan; a smallest group above
  the largest; the same start and return time; an activity at an hour it cannot happen (sunset, stars, sunrise);
  a place, activity, or meeting point that Leal switched off; a family trip for adults only.
- **Copy a trip** starts a new one from the answers of an old one, without photos and dates.
- Editing opens the check page: each part has its own Edit, so nobody walks the nine steps again.

## Photo instructions (shown beside the boxes)

**Boxes:** cover: travelers at the main place; the main place; people doing the main activity; your guide with
a group; another stop on the plan; the meal or the camp; the vehicle; where travelers sleep (overnight).
At least 6 photos, aim for 10, 15 at most. At least 3 show travelers.

**Always:** taken on this trip, by you or your travelers. Landscape, at least 1280 pixels wide. In color, sharp,
in daylight. People in it agreed; children only with a parent's yes.

**Never:** text, prices, the program, or phone numbers. Posters, flyers, collages, frames. Logos or watermarks.
Pictures from the internet or made by AI. Screenshots, selfies, black and white, heavy filters. Dark or blurry
pictures, or the same moment twice.

The form checks shape, size, count, and boxes by itself. It cannot see text, people, or a copied picture, so
an admin looks at every photo an agency sends (Admin → Photo check) before travelers see it.

## Acceptance criteria

1. A trip publishes only when every asked question is answered, no clash is left, and the photo boxes are
   filled. The database enforces it too (`private.guard_trips()`), not only the form.
2. No agency free text reaches the page, except existing trips until they are moved (criterion 7).
3. Every included and not included line is a phrase of three words or more, in English and Arabic.
4. Every paid extra shows its price; "No extra costs" shows only when there are none.
5. A bed or a night can be offered only on an overnight trip.
6. The grader gives 100 to every trip that can publish.
7. Published trips stay live as they are. Their next edit asks the open questions first.
8. Phone first: every step works at 390 pixels, in English and Arabic.

## Owner decisions (2026-12-28)

1. **Group trip: show it clearly.** The page says "Small group trip: up to 12 travelers" (up to 15 travelers on
   a day trip, 18 overnight; above that "Group trip"), the smallest group, and what happens below it: a full
   refund or another date, the traveler's choice. Payment and seats are unchanged. No group prices and no
   private trips.
2. **Photos: the form checks shape, size, count, and boxes; an admin approves each photo before it shows.**
3. **Unlimited seats are not offered on new trips.** The largest group is the most seats a date can have. Old
   trips keep what they have until they move to the form.
4. **Magic Lake:** the owner sends the agency a message with the corrections, the open answers, and the photo
   list. Nobody edits the live trip for them.

## How it is built

- **Two copies of the answers.** `trip_drafts.answers` is what the agency is writing, saved after each answer.
  `trips.answers` and `trips.page` are what is live. Editing a live trip changes nothing public until it is
  published again.
- **One way in.** The server action checks the session, every answer against the lists, and the clashes, writes
  the page in both languages (`src/lib/trips/standard/compose.ts`), and calls `api.apply_trip_form` (service
  role only), which also fills the older columns that search, comparison, checkout, emails, and structured data
  read (`derive.ts`). For an agency login every content column of a trip is read only in the database
  (`private.guard_standard_trips`), so the Data API cannot bring free text back. The audit log keeps the person.
- **Publishing and photos.** "Send to Leal and publish" marks the draft as sent. The trip goes live by itself
  when the last photo it needs is approved. A changed answer takes it out of the line. Replacing a photo of a
  live trip keeps the approved one on the page until the new one passes.
- **An approval is for what the photo shows.** `trip_media.approved_for` keeps the place, activities, vehicle, or
  bed it was checked against. When the plan changes so that the photo no longer fits, its box is open again.
  `trip_media.on_page` is the one rule for visitors: approved, and part of the page as it is live now.
- **A trip that passes the photo check but cannot go live** (a date that no longer fits, for example) keeps the
  reason in `trip_drafts.held_back`; the form shows it and gives the button back. Taking a trip off the site
  takes it out of the line, so an approval never puts it back by itself.
- **Sent back photos** carry one of eight reasons, shown in the photo's box and on the trip's card in the portal.
  No email goes out for it (not asked for; easy to add).
- **The lists** (`trip_options`) are seeded by the migration for the seven destinations and kept in Admin → Trip
  lists. Items are switched off, never deleted. "Not in the list?" writes a `trip_option_requests` row (at most
  20 open per agency) that only admins and that agency read.
- **Dates.** A standard trip's dates leave at the form's time and hold at most the largest group, and a new one at
  least the smallest. Shrinking the group below a coming date is refused with the date and its seats. A date from
  before a new start time keeps its own; the form says so.
- **Old trips** (`standard = false`) stay live as they are. An agency's next edit opens the form, filled from
  what the old trip already says. An admin can still correct one in the old editor.

## What this gives up

- Agencies lose their own voice; two trips to the same place read alike. Photos, prices, the plan, and reviews
  set them apart. For search engines, similar text is weaker than original text, so destination pages must carry
  the unique writing.
- Someone at Leal keeps the lists. The first version needs the places and meeting points of each live destination.

## The grader, and what 100 means

`scripts/trip-grader/grade.ts` gives 100 points over 34 checks on what a finished page must tell a traveler,
each with its source in the research. It runs with the unit tests.

| | Score |
|---|---|
| Magic Lake as it is live | 6 |
| Rebuilt only from the agency's flyers, nothing guessed | 51 |
| A finished example (sample facts, marked as such) | 100 |
| Random finished forms | all 100 |

We wrote both the form and the grader, so 100 means "complete, consistent, and the same everywhere", not
"travelers will like it". To test that it is not a rubber stamp, each check is broken once in the tests, and the
grader notices every time. Whether a photo has text or people comes from whoever labels it.

## After the reviews (2026-12-28)

Fresh security and slice reviews of the merged code confirmed 11 problems. All are fixed on
`fix/standard-trips-review`, each with a test:

| Problem | Now |
|---|---|
| An agency chose a photo's id, so it could swap the file an admin was looking at | The database gives the id; an approval names the file it saw |
| Approved photos stayed when the trip moved to another place | An approval counts only for what the photo was checked against |
| A date sent as cancelled skipped the largest group | The group check runs after the guard that settles the status |
| Taking a trip off the site left it in line, and a later approval put it back | Off the site or hidden means out of the line |
| A trip refused after its last photo waited for ever, without a word | The reason and the button come back; the trips list says it could not go live |
| Sunset, stars, and sunrise at any hour | Refused at the wrong hour |
| Overnight trips had no time check, and one place on two days contradicted itself | Each day is added up; the page names the day |
| Equipment priced "for each item" was shown as the price of the set | One price per item |
| No vehicle and several stops: nobody said travelers move themselves | "Any transport between the stops" is listed as not included |
| Compare said "Included" for a snack | Compare names the meals |
| A photo approved for a page still being written showed on the old live trip | It waits for the page it belongs to |

Also: the way between two stops is asked and counted in the plan's clock; costs are named in Arabic on the
booking page, in emails, and in Compare; a video must be played before it is approved; Arabic digits work in every
number field.

Still open: somebody who knows these places should read the list texts once.
