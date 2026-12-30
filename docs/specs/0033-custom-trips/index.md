# 0033. Custom trips: ask for a trip, agencies send offers

**Date**: 2026-12-30
**Status**: Accepted, merged 2026-12-30 in four slices (PRs #89, #91, #93, #94; owner request and answers 2026-12-30). The switch is off until the owner has tried it with one agency
**Branch**: `feat/custom-trips`
**Amends**: spec 0031 (owner decision 2, only for private offers), spec 0012 AC-9b (sign in email cap),
spec 0004 (what a booking snapshots), spec 0022 (reviews of custom trips), the `main` freeze (lifted for this spec)

**Number**: was 0032 until 2026-12-30; promo codes keep that number (`docs/specs/0032-promo-codes.md`)

## Summary

A signed in customer describes the trip they want: date, people, activities, length, and places if they
have any in mind. Agencies working in those places get the request and each can send one offer. The
customer compares the offers on a new page called **Custom trips**, opens one as a full trip page in a
panel, and pays for one. The paid one moves to My bookings and every other offer is deleted.

Offers live in their own tables. One becomes a trip only when the customer taps Book, and that trip is
private, so an offer can never appear in search, on Google, or on a public page. The way money moves
(hold, XPay, refund, payout) stays as it is. Checkout learns three things: a group price, a fixed email, and private trips.

## Owner decisions (2026-12-30)

| Question | Decision |
|---|---|
| Name | **Custom trips**, Arabic «رحلات حسب الطلب» |
| Who comes | Family, Youth, Couple, Solo, or Friends, plus the number of adults and each child's age |
| Date | One date, with an optional "3 days either way is fine" |
| Length | Same day, or 1 to 14 nights |
| Activities | Picked from Leal's list, plus up to 5 short texts of their own |
| Also asked | Starting city. Optional: place to sleep, and a budget per person in any of the site's currencies |
| Who gets it | Agencies with a live trip in a requested place, plus agencies that added the place to their profile |
| Several places | One offer covers all of them |
| Open requests | One at a time for each customer |
| Offers | One per agency, which can edit or withdraw it until the customer starts paying |
| Price | The agency picks: per person, or one price for the whole group |
| Photos | The agency uploads them and they show without an admin check |
| Open time | 7 days, or 2 days before the trip, whichever is first. The customer can extend once by 7 days |
| Earliest date | 4 days from today |
| Cancellation | Same as every trip: full refund until 24 hours before |
| Emails | To agencies: new request, and offer booked. To the customer: new or changed offers. Admin: only the usual confirmed booking email |
| Agency address | The private contact email, else the login email |
| Email limit | At once up to a daily cap, then one summary email. The room comes from sign in codes (50 a day becomes 30) |
| Agencies that lose | A short line in the portal for 10 days, nothing else kept |
| Admin | A list with a remove button, no emails |
| Entry points | Home, the end of the trips list, an empty search, and the account menu |
| Reviews | Allowed, and they count toward the agency's rating. The public sees only "Custom trip", no title and no link |
| Rollout | Merged behind a switch that starts off |

## Requirements

**User stories**

- As a customer, I want to describe my trip once, so that agencies come to me with prices.
- As an agency, I want to see what a traveler wants and answer with a full offer, so that I win a booking
  I would never have seen.
- As Leal, I want the booking to run through the same checkout, so that money and refunds stay safe.

**Acceptance criteria**

*The request*

- **AC-1 (sign in)**: `/custom-trips/new` needs a signed in customer. A signed out visitor goes to
  `/sign-in` and comes back to the form. A staff session goes to `/staff`.
- **AC-2 (fields)**: the form asks what the table above says and refuses anything outside it: at least 1
  adult and at most 10 people; ages 0 to 17; Couple is 2 adults and Solo is 1, both without children;
  Youth and Friends have no children; at least 1 activity, from the list or their own; own activities
  of 2 to 60 characters, refused when they hold a phone number, email, or link (`contact_in_text`).
  "Place to sleep" shows only with nights. The database enforces every limit too.
- **AC-3 (date)**: the date is 4 to 365 days from today in Egypt. With the tick, an offer may use any day
  up to 3 days before or after it, but never one less than 2 days after the request closes.
- **AC-4 (places)**: only places that at least one agency serves can be picked. With none picked, the
  request goes to every active agency that serves any place.
- **AC-5 (one open)**: a second request while one is open is refused, two taps at once included. The
  customer can cancel theirs at any time except during a payment. At most 3 new requests in 24 hours for each account.
- **AC-6 (who gets it)**: an agency receives a request when it is active and has a live trip in one of the
  places or added one to its profile. The list is fixed when the request is sent. The customer sees the
  real number of agencies it went to.

*The offer*

- **AC-7 (portal)**: the portal has a **Custom trips** section with open requests, my offers, and booked
  ones. A request shows everything the customer asked, never their name, email, or phone.
- **AC-8 (the form)**: the offer uses the standard trip form. City, length, places, group size, and the
  date (unless flexible) are filled in and locked, and "Good for" is not asked. Place to sleep and
  activities start from the customer's wishes and can be changed; the offer page says where they differ.
  Each own activity gets one answer: in the price, extra with its price, or not possible. Stops may come
  from every requested place, and each requested place needs at least one stop. When the customer named no
  place, the agency picks from the places it serves. A trip for one person works.
- **AC-9 (price)**: per person (adult price, and a child price up to an age) or one price for the group.
  The offer always shows the total for this group. Costs paid on the day are listed beside it.
- **AC-10 (photos)**: 3 to 8 photos, landscape, at least 1280 pixels wide. They show at once. They can
  never move to a public trip.
- **AC-11 (send, edit, withdraw)**: one offer per agency per request. Sending needs payout details, a
  finished form without clashes, and an open request. A sent offer that changes is marked "Updated".
  Editing and withdrawing are refused while the customer holds it in checkout. Withdrawing deletes it. A
  payment that arrives later for an edited, withdrawn, or removed offer is refunded, never confirmed.

*Choosing and paying*

- **AC-12 (cards)**: `/custom-trips` shows the open request and one card per offer: photo, agency (with
  Verified mark and rating where they exist), total, per person price, date, length, and how many of the
  requested activities it has. Newest first (by when it was first sent), sortable by price. Nothing is called best.
- **AC-13 (the panel)**: a card opens the full trip page in a panel over the list, not a new page: from the
  bottom on phones, from the side on wide screens. The address changes to `?offer=<id>`, so Back closes
  it and an email can link to it.
- **AC-14 (book)**: "Book this offer" holds the seats for 10 minutes and opens the normal checkout. People,
  price, and date are fixed there, and the email is the account's own, so the booking always lands in
  My bookings. If the offer changed since it was opened, booking is refused and the new version shows.
  Tapping Book again, in another tab or on another device, reopens the same checkout.
- **AC-15 (one booking)**: one request ends in at most one confirmed booking, whatever happens in two tabs.
  A second payment that still arrives is refunded in full by the existing refund path.
- **AC-16 (not paid)**: an abandoned or failed payment changes nothing: every offer is still there.
- **AC-17 (paid)**: the request becomes booked in the same transaction that confirms the booking. All other
  offers, with their text and photos, are deleted right after, and again by the hourly job if that failed.
  Custom trips is then empty and ready for a new request.
- **AC-18 (kept)**: the booked trip stays for the customer (My bookings, with the full trip panel), the
  agency (portal bookings with the customer's name and phone as today, and Custom trips), and the admin
  (Bookings and Custom trips). Nobody can change it after Book, neither the agency nor an admin.
- **AC-19 (private)**: a private trip appears in no public page, search, comparison, sitemap, price range,
  suggestion, or IndexNow call, and its web address is a 404 for everyone. A review of it shows publicly as
  "Custom trip", without its title or a link.

*Ending, emails, admin*

- **AC-20 (closing)**: at its closing time a request stops taking offers and bookings. A payment already
  started may finish. Unbooked offers are then deleted, as they are when the customer cancels.
- **AC-21 (the 10 day line)**: an agency whose sent offer was not booked sees one line with places, date, and
  "the traveler chose another offer", "the request closed", or "Leal removed this offer". It disappears
  after 10 days, and so does an unbooked request.
- **AC-22 (emails to agencies)**: a new request is emailed once to each receiving agency; past the day's cap
  it goes in one summary the next morning. The agency that wins gets a "booked and paid" email.
- **AC-23 (emails to the customer)**: the first offer is emailed at once; later offers and changes are grouped,
  at most one email every 3 hours. The normal confirmation email follows the payment.
- **AC-24 (admin)**: Admin, Custom trips lists requests and offers and can remove either, with a reason in the
  audit log. No admin email goes out before a confirmed booking.
- **AC-25 (switch)**: with the switch off nothing shows and the pages are a 404. In **test** the pages work
  from their address only, and requests reach only the one agency an admin picked. **On** opens it to all.
  Turning it off stops new requests, offers, and checkouts; a payment already started finishes, and booked
  trips stay visible to everyone who had them.
- **AC-26 (languages and phones)**: every screen and email works in English and Arabic and at 390 pixels.
  Agency emails carry both languages, because no agency language is stored.

## Decision

**Chosen option**: Option 2, offers in their own tables that become a private trip at Book.

**Implementation skills**: `supabase` (`supabase/agent-skills`, `.claude/skills/supabase/`) ·
`supabase-postgres-best-practices` (`supabase/agent-skills`, `.claude/skills/supabase-postgres-best-practices/`) ·
`resend` (`resend/resend-skills`, `.claude/skills/resend/`)

## Rationale

Reasoning and options: see [rationale.md](rationale.md).

## Feature design

### Data model

New tables, all with row level security, no anonymous access, and grants listed one by one.

| Table | Columns | Rules |
|---|---|---|
| `agency_destinations` | `agency_id`, `destination_id` | Key is both. The agency edits its own in Profile; admins read |
| `custom_requests` | `id`, `user_id` (null after account deletion), `status`, `trip_date`, `flexible`, `city`, `nights` (0 to 14), `group_type`, `adults`, `child_ages smallint[]`, `activities text[]`, `own_activities text[]`, `stay` null, `budget_amount` and `budget_currency` null together, `locale`, `closes_at`, `extended_at` null, `closed_at` null, `booking_id` null, `offers_emailed_at` null, `created_at` | Unique on `user_id` where `status = 'OPEN'`. `booking_id` is set exactly when `BOOKED` |
| `custom_request_destinations` | `request_id`, `destination_id` | Zero or more |
| `custom_request_agencies` | `request_id`, `agency_id`, `emailed_at` null, `email_refused_at` null, `outcome` null (`won`, `chosen_other`, `closed`, `removed`) | Who received it. `outcome` is set only for an agency whose offer was sent, in the transaction that deletes the offer. After `removed` that agency cannot offer again on this request |
| `custom_offers` | `id`, `request_id`, `agency_id`, `status` (`DRAFT`, `SENT`), `offer_date`, `draft_answers` (being written), `answers`, `own_answers` (for each own activity: its number, `included`, `extra`, or `no`, and the EGP price of an extra), `page` (English and Arabic), `fields` (what `deriveFields` makes: titles, summary, length, inclusions, plan, extra costs, meeting point, ages, main destination), `price_basis` (`person`, `group`), `group_price_piasters` null, `version`, `draft_version`, `sent_at`, `changed_at` | Unique on request and agency. Size limits as `trips.answers` and `trips.page`. The customer sees only what was sent, never the draft |
| `custom_offer_media` | `id`, `offer_id`, `storage_path`, `position`, `width`, `height` | 3 to 8 when sent. Path is `trips/<offer id>/<uuid>.jpg` |
| `private.custom_media_trash` | `name`, `queued_at` | Files that left an offer, waiting to be deleted in R2. A file is deleted only when neither an offer nor a trip uses it |

Changed tables:

| Table | Change |
|---|---|
| `trips` | `status` gains `private`: set only on insert by the system, never left, never public. New, only on private trips: `custom_request_id` (set null if the request goes), `custom_offer_id` and `custom_offer_version` (unique together), `group_price_piasters` null. `group_max` may be 1. `trips_publish_times` treats `private` like `draft` |
| `trip_media` | On a private trip the file path may sit in the offer's folder (`custom_offer_id` beside `trip_id` in the path check) |
| `bookings` | `group_price_piasters` null, fixed after insert. When set, the adult and child prices are null and the total equals it; otherwise today's rule holds. `agency_email_sent_at` null |
| `site_settings` | `custom_trips` (`off`, `test`, `on`; starts `off`), `custom_trips_test_agency_id` null |

### States

- **Request**: `OPEN` → `BOOKED` | `CANCELLED` (customer or admin) | `EXPIRED`. All three are final and set `closed_at`.
- **Offer**: `DRAFT` → `SENT`. A sent offer that is edited stays `SENT` with a higher `version`. Withdrawn, lost, and closed offers are deleted, not marked.
- Booking, payment, refund, and settlement keep exactly the states they have (rule 5).

### How Book works

A private trip is a **frozen copy of one version of an offer**. It is written once and never edited. An
offer that changed gets a new copy at the next Book.

`api.custom_offer_checkout` does this in one transaction:

1. Takes the same per address lock and active hold limit as a normal checkout, then a lock on this request.
2. Refuses unless the request is open, before its closing time, and this customer's; the offer is `SENT` at
   the version the customer saw; its agency is active; it leaves in more than 24 hours; and the switch allows it.
3. If this version is already held, it returns that booking and the app sets its checkout cookie again.
4. If another offer of this request has an active hold or open payment, it returns that booking's id with
   `other_checkout_open`. The server action, which has proved the customer owns the request, settles its
   payment and cancels it through the functions checkout already uses, without needing that device's cookie, and tries once more.
5. If this version has no copy yet, it writes the private trip from `answers`, `page`, and `fields`:
   `standard` true, slug `custom-<trip id>`, the first photo as `cover` and the rest as `more`, all approved.
6. Makes sure the copy has one scheduled date with exactly this group's seats, then creates the booking hold with the normal snapshot.

**Ending an offer.** Editing, withdrawing, removing, and closing all use one function,
`private.end_custom_offer_copy`. It refuses while a hold is active and otherwise cancels the copy's date in the
same transaction. The existing rule then refunds any late payment, because its date is no longer on sale. A customer's cancel or an
admin's removal first ends a running checkout as in step 4.

**Confirming.** For a private trip, `api.apply_payment_result` also locks the request, found through
`trips.custom_request_id`, after the date. If there is no request, or it is not `OPEN`, the reason is
`departure_unavailable` and the money goes back: when in doubt, refund. Otherwise the request becomes `BOOKED` with
this `booking_id` and `closed_at` in the same transaction. A private trip does not count as "hidden" in the admin email.

**Order of locks.** Every custom trips function takes the request's advisory lock (a named lock that is not a row), then the
dates it needs, then the request, then the offer. Confirming takes booking, payment, date, request, and nothing after it.
So nobody who holds the request ever waits for a date. `checkout_start_payment` refuses a private trip whose date is cancelled or whose request is not open.

**Finishing.** `api.custom_request_finish` (server and job only) sets the outcomes and deletes all of the request's offers, the
winner's row included, since its content is on the private trip. It also removes the copies of other offers. The app calls it, and sends the winner's
email, in `afterPaymentResult` (`src/lib/bookings/payment-flow.ts`), the one step that the webhook, the return page, and the hourly recheck all share.

**One exception to "deleted".** If the customer had opened checkout for an offer and then paid for another,
a booking record exists for the first. Bookings and payments are never deleted, because a late payment must
still find its refund. For those, the text, prices, page, and photos are erased, the date is cancelled, and the trip is renamed
"Custom trip (no longer offered)". Nobody sees it but the audit log and the payment pages.

**What the database must allow or refuse for `private`:**

| Place | Rule |
|---|---|
| `private.guard_trips` | Keeps `private` on insert for the system only (today every insert becomes `draft`). Only the system erases or deletes one |
| Trips, dates, and photo guards, `apply_trip_form`, `create_departures`, `update_departure`, `agency_set_departure_seats` | Refuse a private trip for agencies and admins |
| `private.media_file_in_use`, `private.owns_trip_folder`, the unused file count and sweep | Know the photos and folders of offers |
| `api.agency_bookings` | Includes private trips (today it lists only published and unpublished ones) |
| `api.agency_trips`, the admin trips list, `TripStatus` in the app | Leave private trips out |
| `api.agency_departures`, the portal and admin dashboards | Show the date only once it is booked, linked to the custom trip page, without the seat editor |
| `api.reviews_of_agency` | Title "Custom trip" in both languages, no slug. Admin and portal review lists keep the real title |
| Links to `/trips/<slug>` on checkout and booking pages | Go to Custom trips, or open the panel |

### The offer form

The standard form gets an **offer mode** in TypeScript and in SQL, changed together and pinned by the same tests:

- `groupMax` may be 1. `priceBasis` is asked first; with `group`, `price` and the child price are not asked and `groupPrice` is.
- `clashes` and the writer take a list of allowed places instead of one. The lead sentence joins their names
  in each language ("Cairo and Luxor", «القاهرة والأقصر»). Moving between cities uses the existing "way there from the stop before", up to 10 hours by road.
- An own activity appears as the customer typed it, escaped, on both language pages. An extra goes into `extra_costs` as optional and
  counts toward its 15 lines. One in the price counts as "something in the price". Every stop still needs an activity from Leal's list.
- A request with only own activities is fine: the agency plans the stops and answers each one.
- No question about children's prices is asked when no child comes.

### Surface

Customer (own session; the database checks the tourist mark as My bookings does):

| Function or page | Inputs | Output | Main errors |
|---|---|---|---|
| `api.custom_request_options()` | none | activities, served places, cities | `feature_off` |
| `api.create_custom_request(...)` | the form's fields, locale | request id, number of agencies | `request_open`, `too_many_requests`, `date_out_of_range`, `contact_in_text`, `no_agency` |
| `api.my_custom_request()` | none | the open request, its offers with page and photos | none |
| `api.extend_my_custom_request(p_request_id)` | the request on the page | new closing time | `already_extended` |
| `api.cancel_my_custom_request(p_request_id)` | the request on the page | ok | `payment_open` |
| `api.custom_offer_checkout(...)` (secret key; the action proves the session first) | user id, offer id, version, client hash, checkout settings | booking id and reference, hold end | `offer_changed`, `offer_gone`, `other_checkout_open` (with its booking id), `request_closed`, `departure_closed`, `too_many_holds` |
| `/custom-trips`, `/custom-trips/new` | | pages, `noindex`, `no-referrer` | |

Agency (own session, own rows only):

| Function or page | Inputs | Output | Main errors |
|---|---|---|---|
| `api.agency_custom_requests(p_page)` | page | requests without any customer identity, own offer state, 25 a page | |
| `api.save_custom_offer_draft(...)` | request id, answers, own answers, date, draft version | offer id, new draft version | `draft_changed`, `request_closed` |
| `api.apply_custom_offer(...)` (secret key, after the server checked the answers and wrote the page) | user id, offer id, answers, own answers, page, fields, price, date, draft version | new version | `offer_in_checkout`, `payout_details_required`, `photos_needed`, `date_out_of_range` |
| `api.withdraw_custom_offer(p_offer_id)` | offer id | ok | `offer_in_checkout` |
| `api.add_custom_offer_photo`, `api.remove_custom_offer_photo`, `api.order_custom_offer_photos` | offer id, file or order | the photo list | `photo_not_landscape`, `photo_too_small`, `media_limit`, `upload_missing`, `offer_in_checkout` |
| `/portal/custom-trips`, `/portal/custom-trips/[id]` | | pages | |

Admin: `api.admin_custom_requests(p_status, p_page)`, `api.admin_remove_custom_request(p_id, p_reason)`,
`api.admin_remove_custom_offer(p_id, p_reason)`, `/admin/custom-trips`, and the switch in Admin → Site content.

A photo change on a sent offer counts as a change: new version, "Updated".

Jobs: pg_cron `custom-trips-tick`, hourly at minute 50. In SQL it closes requests past their time that have no active hold or open payment; finishes booked ones; and deletes unbooked requests 10 days after closing.
It calls `/api/cron/custom-trips` (existing `CRON_SECRET` and Vault entries) only when an email is due or a
file waits to be deleted.

### Value sourcing

| Where | Value | Source |
|---|---|---|
| Request | Today, 4 day limit | Database clock in `Africa/Cairo` |
| Request | `closes_at` | The earlier of now + 7 days and 00:00 Cairo time, 2 days before `trip_date`. Extending adds 7 days under the same limit |
| Request | Places on offer | `destinations` with an active agency by the AC-6 rule |
| Request | Number of agencies | Count of `custom_request_agencies` rows just written |
| Portal | Budget in EGP | `budget_amount` × the stored rate for that currency; with rates older than 3 days, only the customer's own figure |
| Offer | Locked answers | City, nights, places, and `trip_date` from the request; `groupMax` and `groupMin` = number of people |
| Offer | "Good for" | From `group_type`: Family → families; Youth → adults; Couple → couples; Solo → solo; Friends → groups |
| Offer | Main destination of the trip | The place of the stop marked main, else the first stop |
| Offer | Leaving time | `answers.start` on `offer_date`, turned into an instant by `private.cairo_instant` |
| Offer | Children who pay the child price | Ages up to the offer's `childMaxAge`; older ones count as adults. With "same price", or when the form does not ask because the youngest age is 12 or more, all ages 0 to 17 count as children at the adult price |
| Booking | Adults and children with a group price | The request's own counts: `adults`, and every age 0 to 17 as a child |
| Offer | Earliest date allowed | The later of `trip_date` (minus 3 days when flexible) and `closes_at` + 2 days. Extending never moves `closes_at` past 2 days before the earliest day the request allows. It never depends on the offers: agencies read `closes_at` |
| Offer | Trip content at Book | `custom_offers.answers`, `page`, `fields`, and `custom_offer_media`, copied as they are |
| Offer | "Updated" mark | `version` above 1, with `changed_at` as its time |
| Checkout | XPay lines with a group price | One line, "<trip>, group of N", quantity 1, the group price |
| Offer | Total | Group price, or adults × adult price + children × child price, computed in the database |
| Offer | Too young | A clash when `minAge` is above the youngest child's age |
| Card | Activities matched | Requested codes found in the offer's stops, plus own activities not answered "not possible" |
| Card | Rating, Verified mark | `api.ratings_of_agencies` while reviews are on; `agencies.verified_at` |
| Card | Display currency estimate | The existing component, under the EGP price |
| Checkout | Email | The confirmed email of the request's `user_id` in `auth.users`, lowercased. `api.checkout_save_details` puts it in place of whatever was sent, and the field shows as fixed |
| Checkout | Hold, cutoff, commission, cancellation | `src/config/platform.ts`, as today |
| Booking page | Trip details | The private trip, read by the server after the existing booking access check |
| Email | Agency address | `agency_contacts.email`, else the oldest active login of the agency |
| Email | Customer address and language | The account's email, `custom_requests.locale` |

**Readers that need the group price case**: `api.checkout_create_hold`'s sibling above, `private.guard_bookings` (price check and
fixed columns), `private.date_prices` (never called for a private trip), the XPay lines in `src/lib/bookings/actions.ts`,
`src/lib/bookings/queries.ts`, `order-summary.tsx`, the admin booking page, `src/lib/admin/operations-queries.ts`, and the price block of the
trip page when it shows in the panel. Each shows "Group of N" and the total, never a price per person.

### Email budget

| Budget a day | Today | New |
|---|---|---|
| Sign in codes, all customers | 50 (20 an hour, warning from 25) | **30** (20 an hour, warning from 15) |
| Staff emails | 20 | 20 |
| Custom trips | none | **20**: at most 14 to agencies, so at least 6 stay for customers |
| Left for bookings | 30 | 30, which now also covers the winning agency's email |

- Counted with the existing `api.consume_rate_limit`, per UTC day as the sign in cap is: `ctmail:agency:day` (14) and
  `ctmail:customer:day` (6). The winner's email belongs to the bookings share and is never held back.
- Past the 14, waiting agencies get one summary each from 08:00 Egypt time the next day, oldest first,
  out of that day's 14. An agency still waiting when the request closes is not emailed.
- Past the 6, a customer's email waits for the next hourly run that has room. One is due when an offer is newer than
  `offers_emailed_at` and that is empty or at least 3 hours old.
- Idempotency keys: `<request>:<agency>:request`, `digest:<agency>:<date>`, `<request>:offers:<hash of the offers and versions named>`,
  `<booking>:agency`. A row is marked sent only after Resend accepts it.

| Email | Says | Button |
|---|---|---|
| New request (agency) | Places, date, length, group and ages, activities, closing time | The request in the portal |
| Summary (agency) | How many requests wait, one line each | Custom trips in the portal |
| New offers (customer) | How many are new or changed, each with agency, total, and date | Custom trips, or the one offer |
| Booked and paid (agency) | Reference, trip, date, group, total. No name or phone | The booking in the portal |

### Invariants

- One `OPEN` request per customer; one offer per agency and request; one `BOOKED` booking per request.
- Seats of a private date equal the group's size, and rule 1 still guards them.
- A private trip never changes after it is written, except when the system erases it.
- A payment confirms a private trip only while its request is `OPEN`. Anything else is refunded.
- `private` is a dead end: no path from it to `published`, for any role.
- The price a customer pays is the one on the version they opened (rule 2).
- An agency never learns another agency's offer, price, or number of offers.
- Customer and agency texts are always shown escaped (rule 11).

### Security model

- **Customer**: only their own request and its sent offers, through functions that check the tourist mark. Drafts are never shown.
- **Agency**: only requests it received and its own offers. The function that lists requests has no column for the
  customer's identity. Name and phone appear after payment, in portal bookings, under today's 7 day rule.
- **Rule 9 grows by one line**: a signed in account may also start a checkout for an offer on its own request. From
  there the checkout cookie acts, as for any booking. What an account may do to a booking does not change.
- **Admin**: reads all, removes with a reason. Never edits an offer.
- **Account deletion**: deleting the account closes its open request in the same step, before the login is removed. During a
  payment it is refused with a message to finish or cancel first. A booked trip stays, as every booking does today.
- **A login removed outside the app** (the project's dashboard) takes its unbooked requests with it, by a trigger. So does
  deleting the account, after the open request is closed and audited.
- **Children's ages** are personal data. Agencies see them without a name, they are cleared from unbooked requests at
  closing, and the Privacy page gains a paragraph.
- **Audit (rule 7)**: request sent, booked, cancelled, expired, removed; offer sent, changed, withdrawn, removed; the
  switch. Values are status, price, and date only, never the customer's own words.
- **Analytics**: `custom_request_sent`, `custom_offer_opened`, `custom_offer_booked`, with counts and no text or ids. Own activities are masked in replay.

### Configuration

No new environment variable. New `platform.customTrips`: people, lead days, open days, closing days, flexible
days, photo counts, own activity limits, email caps. pgTAP (database tests) and a unit test pin the numbers the database also holds.

### Critical test scenarios

Tests first for everything marked *.

- *Send, offer, book, pay: the request is `BOOKED`, one booking is `CONFIRMED`, zero offers remain (AC-14, AC-17).
- *Two tabs pay for two offers: one confirms, the other is refunded (AC-15). Raced with two sessions, no deadlock.
- *A payment for an offer that changed after checkout opened is refunded, never confirmed at the old price (AC-14).
- *An agency edits while the customer pays: `offer_in_checkout` (AC-11).
- *An offer is withdrawn after its hold ended, then the payment arrives: refunded (AC-11).
- *The agency's own login and an admin try to change the booked trip, its date, and its photos: refused (AC-18).
- *The winning agency sees the booking with name and phone in the portal (AC-18).
- *The winner's photos survive the deletion of the offers (AC-17, AC-18).
- *Two Book taps on one offer, and one from another device: one booking, no "sold out" (AC-14).
- *Solo traveler, group price, two cities, own activities only: each can be sent and booked (AC-8, AC-9).
- A review of a booked custom trip shows publicly as "Custom trip" (AC-19).
- *Group price: total, refund, settlement, emails, admin and portal pages all show it, with no per person price (AC-9).
- *Another agency, another customer, a signed out visitor, and a staff session read nothing (AC-7, AC-19).
- *The anonymous role finds no private trip, photo, date, price range, or sitemap line (AC-19).
- *Two requests sent at once: one is refused (AC-5).
- Failed payment: all offers are still there and another can be booked (AC-16).
- Closing time passes during a payment: it still confirms (AC-20).
- The 15th agency of the day waits for the summary; the four budgets add up to 100 or less (AC-22).
- The customer deletes their account with an open request: it closes and the offers go (AC-20).
- The deletion fails after payment: the hourly job finishes it, files included (AC-17).
- Switch in test: only the picked agency receives (AC-25).

## Build plan

Four slices, each a working thread from database to screen, each its own PR behind the switch (tracer
bullets: a thin path through every layer first). Order inside a slice: migration, database tests, data layer, actions, screens.

**Slice A: ask and receive** (built 2026-12-30)

1. ✅ Migration: the switch, `agency_destinations`, request tables, their functions and guards, AC-6 matching, audit. Satisfies **AC-2** to **AC-6**, **AC-25**
2. ✅ Request form and `/custom-trips` with the open request, cancel, and extend. Satisfies **AC-1** to **AC-5**, **AC-26**
3. ✅ Portal section with requests, and "Places we work in" in the agency profile. Satisfies **AC-6**, **AC-7**

**Slice B: offer and compare** (built 2026-12-30)

4. ✅ Migration: offers, photos, file trash, folder and file in use checks. Satisfies **AC-10**, **AC-11**
5. ✅ Standard form for offers: locked answers, several places, own activities, group price, writer and derived fields. Satisfies **AC-8**, **AC-9**
6. ✅ Offer photos, send, edit, withdraw. Satisfies **AC-10**, **AC-11**
7. ✅ Cards and the panel, reusing the trip page's sections. Satisfies **AC-12**, **AC-13**

**Slice C: book and pay** (built 2026-12-30; it followed [promo-codes.md](promo-codes.md): promo codes apply to custom trips, and this slice
builds on their functions)

8. ✅ Migration: `private` trips and the table of rules above, group price on trips and bookings, `custom_offer_checkout`, ending, confirming, finishing. Satisfies **AC-9**, **AC-14** to **AC-17**, **AC-19**
9. ✅ Checkout, booking page, emails, reviews, portal, and admin pages for private trips and group prices. Satisfies **AC-9**, **AC-14**, **AC-18**, **AC-19**
10. ✅ Hourly job: finishing and R2 files (closing and the 10 day cleanup came with slice A, after its reviews). Satisfies **AC-17**, **AC-20**, **AC-21**

As built, where the text above left it open:

- A copy that ends is always emptied and never deleted, because its booking record needs the row.
- Finishing takes the booking's id, so the payment code needs to know nothing about requests.
- A payment nobody settled yet also counts after its hold ended: cancelling, a new request, and deleting the account
  ask the provider first. The job stops waiting after two days, and money that still arrives is refunded.
- An agency that has booked custom trips keeps the menu item and the list while the switch is off.
- "Back to your offers" on an ended checkout is a 404 if the switch was turned off during that checkout. Accepted: the
  booking stays, and Leal turns the switch.

**Slice D: tell and open** (built and merged 2026-12-30)

11. ✅ Emails, caps, summary, and the new sign in cap. Satisfies **AC-22**, **AC-23**
12. ✅ Admin list and removal. Satisfies **AC-24**
13. ✅ Entry points, privacy text, analytics events. Satisfies **AC-25**, **AC-26**
14. ✅ End to end test at 390 pixels in both languages, then fresh slice and security reviews. Covers all criteria

As built, where the text above left it open:

- `custom_offers.emailed_version` says which version the traveler was told about, so a change is told once.
- "Once a morning" is the first hourly run after 08:00 Egypt time. A request sent the same day waits for the next morning.
- An agency without any working address gets no email and is not counted; its portal still shows the request.
- A provider that fails ends that run: an agency then hears of the request in the summary, a traveler within the hour.
  "Too fast" is asked again, and a run keeps under 2 emails a second. An address the provider refuses for good is
  skipped: an agency is tried again a day later, a traveler with the next new or changed offer. What was not sent gives
  its place in the day's cap back.
- Past half of the travelers' 6 a day, emails about changes alone wait, and new offers go first. So an agency that keeps
  changing its offers cannot use up what announces the others'.
- An admin removes offers that were sent. A draft stays its agency's, unread.
- The admin's reason stays in the audit log. Neither the traveler nor the agency reads it.
- Agencies' emails carry the children's ages, as the table above says. The Privacy page says that sent emails stay in
  their mailboxes.
- The end to end test runs in **test** mode with its own agency, so other journeys never see the feature.

The owner then tests with one agency in **test**, and turns it **on**.

## Consequences

**Positive**

- Customers who find nothing suitable have a way to buy instead of leaving.
- Leal learns what people ask for, in their own words.
- Public pages, seats, and money keep their rules; the new status is excluded everywhere by default.

**Negative**

- **Unchecked photos can show a phone number, a logo, or a stolen picture** to that customer. The admin list can remove an offer, but only after somebody saw it.
- A booking no longer always has a price per person, so every page that shows one needs the group case.
- Only 30 sign in codes a day for everyone, while this feature makes more people sign in. A busy day will refuse some.
- Agencies may meet the customer outside Leal: the offer names the agency, as every trip does.
- A losing agency gets no email, only the line in its portal.
- The offer form is still long. Agencies may answer slowly in the first weeks.
- The form knows roads only. An offer with a domestic flight cannot say so yet.

**Neutral**

- The branch `claude/activities-db` (spec 0030) also changes prices per date and the hold function. Whichever merges second must be rebased with care.

## Follow-up

- [ ] Resend paid plan once sign in codes reach the warning (15 a day)
- [ ] Let agencies start an offer from one of their trips, photos included, if they find the form too long
- [ ] Email for agencies that lose, if they ask for it
- [ ] Owner: decide whether promo codes need a largest discount on custom trips. A price is agreed in private and may be up
  to EGP 10 million, a code can take up to 90 percent off, and Leal pays the discount (security review of slice C)
- [x] Update `context/`, `AGENTS.md`, and the Privacy page with the build
