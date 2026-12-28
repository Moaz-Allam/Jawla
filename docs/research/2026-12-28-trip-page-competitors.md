# Trip pages and agency forms: what the big sites do

*2026-12-28. Read in the browser that day: GetYourGuide, Tripadvisor, Klook, and Trip.com, each on a
Fayoum and Magic Lake day trip, so they compare one to one with our live "Magiclake dayuse" page. Feeds
spec 0031. Prices and review counts are as seen that day.*

## In short

1. The four sites show the same parts in nearly the same order. Our page has fewer, and the agency form
   lets a trip go live with most of them empty (publishing needs 6 things: `src/lib/trips/readiness.ts`).
2. GetYourGuide and Trip.com do not leave the plan to free writing: a stop is a place, minutes, and picked
   activity tags. That is the "no room for additions" the owner asked for.
3. None of the gallery pictures seen on the four sites had text on it. All four pictures of our live
   Magic Lake trip are flyers, and the useful facts are inside them, where search, Arabic, and screen
   readers cannot read them.

## The pages

| Part | GetYourGuide | Tripadvisor | Klook | Trip.com | Leal today |
|---|---|---|---|---|---|
| Photos seen | 54 and 30, people first | 57, people first | 5, places and a person | 17, a group on a 4x4 first | 4 flyers |
| Title with city and places | Yes | Yes | Yes | Yes | Free text |
| Duration | Yes | Yes | Yes | Yes | Yes |
| Start and return time | At booking | Start | Both | Both | Departure, per date |
| Guide languages | Yes | Yes | Yes | Not seen | No |
| Group or private | "Private group available" | "Only your group will participate" | Tag | Tag | No |
| Highlights | 5, verb first | No | Yes | 3 | No |
| Plan | Stops: place, activity tags, minutes | Stops: text, minutes, ticket yes or no | Timed steps | Stops: place, ticket, minutes, drive time | Optional free text |
| Included and not included | Phrases | Phrases, "paid on arrival" said openly | Yes and no list | Phrases | One word each |
| What to bring | Yes | Not seen | Not seen | Not seen | No |
| Not suitable, not allowed | Both | Health limits | Who can join | Both | Minimum age only |
| Know before you go | Yes | Yes | Yes | Yes | Optional notes |
| Meeting and return | Yes | Both | Both | Both | Meeting, optional map |
| Cancellation, reviews | Yes | Yes | Yes | Yes | Yes |

"Not seen" means not found on the page we read, not that the site never shows it.

Pages: [GetYourGuide, From Cairo Fayoum adventure](https://www.getyourguide.com/fayoum-l1724/fayoum-adventure-magic-lake-waterfalls-and-desert-safari-t1361854/)
(4.9, 268 reviews) and [its best reviewed one](https://www.getyourguide.com/cairo-l92/from-cairo-desert-safari-camel-ride-magic-lake-lunch-t362905/)
(4.9, 1,843 reviews), Tripadvisor listing d15524992 (5.0, 26 reviews), Klook activity 122700, and
[Trip.com 112951595](https://us.trip.com/things-to-do/detail/112951595/).

## What they tell agencies to write

- Title: place first, then the kind of trip and what makes it different; no capitals, no price
  ([GetYourGuide quality guidelines](https://supply.getyourguide.support/hc/en-us/articles/29184465026845)).
- Highlights: 3 to 5, each starts with a verb. List what is included and what is not, with tips and on site
  costs. No flowery wording. Say what to bring, who should not come, and what is not allowed
  ([GetYourGuide, describe your activity](https://supply.getyourguide.support/hc/en-us/articles/41000575858333-How-to-describe-your-activity-accurately)).
- Group size is the real maximum. "Small group" is up to 15 on a day trip and 18 on several days. The
  minimum to run is 5 or fewer. The price holds every mandatory fee (same quality guidelines).

## What they tell agencies about photos

| Rule | Who says it |
|---|---|
| No text, logos, watermarks, borders, or collages | [GetYourGuide](https://getyourguide.supply/articles/your-first-photo-can-make-or-break-your-bookings), [Google](https://developers.google.com/travel/things-to-do/guides/partner-integration/image-guidelines), [Airbnb](https://ka.airbnb.com/e/host-experiences-photo-guide-hpc) |
| Cover: a wide shot of the main place with people taking part | GetYourGuide |
| Real moments, not posed; no stock or AI pictures; ask guests first | GetYourGuide, Airbnb |
| Landscape, at least 1280 by 960 | GetYourGuide; 1280 wide also at [CheckYeti](https://help.checkyeti.com/en/provider-help/managing-your-activity-photos-videos-and-pdf-guides) |
| How many: 10 or more; 15 to 20; 6 or more | [GetYourGuide](https://getyourguide.supply/articles/the-essential-guide-to-launching-your-activity-on-getyourguide); Airbnb; Viator (search result text only) |
| A mix: the activity, details, the place, the host | Airbnb, GetYourGuide |

**Not found:** Klook's and Trip.com's own photo rules for agencies. Viator's help pages refused to open, so
its number comes from the search result only. For these three we rely on what their live pages show.

## What people say

**Travelers.** The repeated complaints about tours in Egypt are costs that show up on the day and shopping
stops nobody mentioned (review sites through search results, and
[Pyramids Land](https://www.pyramidsland.com/blog/the-hidden-cost-of-cheap-egypt-tours), a tour seller, so
not neutral). So the form asks for the price of every extra and about shopping stops.

**Agencies.** Viator's supplier site had 1.7 on
[Trustpilot](https://uk.trustpilot.com/review/supplier.viator.com), from only 19 reviews: listings switched
off with no clear way to fix them, and slow support. So our form names each gap and the answer it needs.

**Form research.**
- One question at a time is easier for people who are not confident online, on phones, and when the next
  question depends on the last ([GOV.UK, Tim Paul](https://designnotes.blog.gov.uk/2015/07/03/one-thing-per-page/)).
  A commenter there warns that very long runs of single questions tire people, so we group a few per step.
- Just Eat reported 2 million more orders a year after splitting its checkout into steps
  ([Smashing Magazine, Adam Silver](https://www.smashingmagazine.com/2017/05/better-form-design-one-thing-per-page/)).
  That is a checkout, not a listing form.
- Steps suit people who do a task rarely and slow down people who repeat it; show progress, allow saving,
  and reuse earlier answers ([Nielsen Norman Group](https://www.nngroup.com/articles/wizards/)). So: steps
  for a new trip, sections for editing, and "copy a trip".
- We found no data on how long agencies take to list a trip, or on how many questions is too many. Watch
  one or two agencies fill it in before calling the flow finished.

## Our live Magic Lake page (read 2026-12-28)

| On the page | In the agency's flyers |
|---|---|
| "The day by day plan is coming soon" | A full plan from 8 AM: Tunis Village, waterfalls, hike, Magic Lake, sunset, dinner, campfire |
| "No extra costs" | Pottery, a 4x4 mini tour, horse riding, camp drinks, and extra meals are not included |
| Not included: "Nothing listed yet" | Five items |
| "Accommodation" is ticked | A 12 hour day trip |
| Nothing about what to bring | Eight items, ID first |

The second and fourth rows break rule 2 today, whatever happens with spec 0031.
