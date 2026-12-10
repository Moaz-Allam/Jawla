# 0019. Customer feedback round: home, trip pages, saved checkout details, cancellation requests

**Date**: 2026-12-10
**Status**: Accepted (owner request 2026-12-10; decisions below answered by the owner the same day;
built and reviewed 2026-12-10, merged 2026-12-10 in PR #40)
**Branch**: `feat/customer-requests-0019`

## Summary

The owner's list of changes after launch (2026-12-10), in their order:

1. Remove the flowers in the home hero.
2. A slogan under the logo.
3. Destinations right after the hero, title at the start, no decorations, box shaped cards.
4. Trip cards lose the summary text and the seat counts; the trip page loses its seat counts.
5. The compare page loses its "Current availability" row.
6. The Reserve button moves to the top of the booking card: a light blue box, the number on the left
   and Reserve, in the primary colour, on the right.
7. The trip page's photos and videos go back to a collage at the top of the page.
8. A signed in tourist's checkout details are locked and kept for the next booking.
9. Customers can ask to cancel a booking: a request with a reason that an admin confirms, with a
   "contact support" link.

The brief already lists "Manage/cancel booking", a cancellation page with support, and the
"Cancellation requested" event (§5, §22, §38); items 1 to 8 change earlier specs' look (0005, 0013),
spec 0004 AC-7 (seats shown on the trip page), spec 0008's availability row, and spec 0012's view
only rule for the booking page (item 9).

## Owner decisions (2026-12-10)

| Question | Answer |
|---|---|
| Slogan text | The existing tagline, "Discover and book trusted experiences across Egypt." (Arabic form from `home.tagline`) |
| Checkout lock | Email is always the account email (read only). Name, phone, and nationality are saved to the account after each booking and filled in next time; name and nationality are read only once saved, the phone stays editable, other travellers' names stay editable. The first booking is editable except the email. Settings gets "Your details" to change them. One new table |
| Who may request a cancellation | Anyone who can open the booking page: the email link, the browser that booked, or a signed in account with the booking's email. Nothing changes until an admin confirms. **This changes rule 9's "view only" for the booking page to "view, and ask to cancel"** |
| The number in the Reserve box | The total for the chosen travellers |
| Seat counts | Removed everywhere a customer looks (owner's list item 4 and 5); this overrides brief §5 "View live availability" as a number. Dates that are sold out still say "Sold out" and cannot be picked |

## Decisions made in this spec (owner may change them)

- **"Flowers"** are the two peach flower icons on each side of the hero's label pill. The label
  stays, without them. The destinations section's label loses them too ("remove these svg widgets").
- **"Widgets" in the destinations section** are the two decorative postage stamps beside the title;
  both go. The oval slider goes with the oval shape (`OvalSlider` is deleted, nothing else used it).
- **The summary leaves every trip card**, not only the featured row: it is one shared card.
- **Reserve box placement.** From 1024px it is the first thing in the sticky booking card, and the
  dark price card above it goes: the price block (per person, estimate, child price, fees link) now
  shows in the main column at every width. On phones the box is the foot of the booking sheet,
  sticky at the bottom where the thumb is (as the Reserve button was); the fixed bar under the page
  uses the same light blue ground and a primary button. The total is the box's number; before a date
  is chosen it is the total for the travellers shown (1 adult by default).
- **The travellers limit message** no longer names a number: "No more seats on this date."
- **Cancellation requests**: a reason of 1 to 500 characters; one open request per booking and at
  most 3 per booking; only for a confirmed booking before its departure time. Confirming is the
  existing admin cancel (spec 0009) with "The tourist" as who cancels. The refund rule is brief
  section 19's (a full refund strictly before the free cancellation line, otherwise none unless the
  admin ticks "Refund in full anyway"), measured at the time the request arrived, as Terms 16.5
  already says ("the cancellation time is the time Leal receives the request ... not when support
  later reviews it"; slice review 2026-12-10). Declining needs a short note shown on the booking
  page. When the booking is cancelled any other way, or completes after its trip, an open request
  closes.
- **One new tourist email, for a request sent with the booking link** (owner 2026-12-10, after the
  security review: the link works for anyone the booking email was forwarded to). It goes to the
  booking's lead email in the booking's language: a request came with the booking link, nothing
  changes until the team reviews it, and "if you didn't, message us on WhatsApp so we can keep your
  booking", with the booking link; never the reason. A request from the browser that booked or the
  account sends none. No email for a decline: the booking page shows the request's state, the
  existing cancellation email goes out when it is confirmed, and the team gets an ops alert email for
  each new request.
- **A request asked before the free cancellation line but confirmed after it** refunds in full: the
  database counts the request's arrival (`api.admin_cancel_booking` replaced with that one change),
  the cancel panel shows the same outcome, the admin's request card says so, and the tourist's card
  keeps showing the refund the request was asked under.
- **Review fixes (2026-12-10, `docs/reviews/2026-12-10-0019-*.md`)**:
  - The cancel panel's reason starts as a neutral line ("The tourist's cancellation request (see
    Cancellation requests above).") instead of the tourist's words, which would stay in the audit log
    through the booking's `cancellation_reason`.
  - Both request writers are service role only, so every request passes the server action that
    alerts the team; the account writer takes the session's user id and checks the My bookings test
    again for it.
  - `via` tells three ways apart: `link` (the email link, which works for anyone it was forwarded
    to; the admin card says so), `browser` (the checkout cookie of the browser that booked), and
    `account`.
  - A reason or note is plain text: line breaks normalized, no control characters but the line
    break, no bidi overrides or isolates (`private.has_hidden_characters`, the same set in TypeScript).
  - A decline locks the booking first, in the admin cancel's lock order.
  - The settlements page marks bookings with an open request ("answer it before paying out").
  - The decline note hint says anyone with the booking link sees it.
  - The privacy policy names the saved details and the cancellation reason (both languages).
  - The tagline is 14px (`text-small`), the hold refusal names no seat count, and the pages that
    promised "live seats" now say "live availability".
- **The tagline sits under the logo, beside the home link** (not inside it), so the link keeps its
  name ("Leal home") and its 44px tap target.
- **The link texts that said "no one can change or cancel it with the link"** (booking page,
  confirmation email, contact page answer) now say anyone with the link can see the booking and ask
  to cancel it, but only the team can cancel it, and no one can change it.
- **Seat counts stay in the public departures API** (`/api/trips/<id>/departures`): the picker needs
  them for "Sold out" and the travellers limit, the hold checks again (rule 1), and e2e reads them
  there. No page shows them. `platform.lowSeatsThreshold` and the "Only N seats left" wording are
  removed.
- **The Reserve box comes first in the booking card from 1024px by visual order only**: the tab
  order stays dates, travellers, Reserve Now (a date has to be chosen first).
- **Second round (owner, 2026-12-10, after the merge; no review round by the owner's choice)**:
  - the header shows a short slogan of 3 words at most, "Trusted Egypt trips" ("رحلات مصر
    الموثوقة"), in one line; the long tagline stays the home heading, the site description, and the
    share image text (AC-2);
  - the home destinations are one row that scrolls sideways and snaps, each box a fixed share of the
    width so the next peeks in (AC-3); third round: no scrollbar, round previous and next arrow
    buttons at the row's edges (`ScrollRow`), each moving one box;
  - no flower icons anywhere: `Eyebrow` is text only and `sparkle.svg` is gone (AC-1);
  - from 1024px the title opens the main column, so the sticky booking card starts beside it, and
    the price card is gone; on phones the prices stay under the title as plain text (AC-8). Third
    round: no price block at the top of the booking card either; from 1024px each travelers row
    carries its price per person after its age range ("Age 12 and over · EGP 9,800 each"), so the
    child price stays visible (rule 2), and the mandatory fees stay under the total. The currency
    estimate shows on phones, cards, the listing, and compare, no longer on the desktop trip page;
  - "More trips in <destination>" uses the trip page's width and side padding;
  - third round: the header Menu is back below 1280px (spec 0013 AC-24 amended), a three line
    button in the place of the phone search icon (search trips is its first item), so the header
    keeps its width at 390px.

## Acceptance criteria

### Home and header

- **AC-1**: The home hero's label has no flower icons (`Eyebrow` gains `icons`, default on).
- **AC-2**: The public header shows the tagline under the logo on every public page, in both
  languages, at 14px (`text-small`) and muted, under the logo beside the home link; it wraps on
  phones without widening the page.
- **AC-3**: The destinations section comes right after the hero, before featured trips. Its label and
  heading sit at the start with "View all destinations" at the end (as featured trips); no stamps, no
  flower icons; the destinations are box cards (`rounded-card`, photo filling the box, name and trip
  count over a dark fade at the foot) in a grid of 2 columns on phones, 3 from 768px, 4 from 1280px.

### Seat counts

- **AC-4**: Trip cards show no summary and no seat count; the next date line stays ("Next date:
  12 Dec"), and "Sold out" or "No dates available yet" when there is no open date.
- **AC-5**: The trip page shows no seat count: not in the next date line, not on the date buttons,
  not in the travellers limit message, not in a hold refusal. A sold out date still says "Sold out"
  and is disabled. The hold still checks seats in the database (rule 1 unchanged). Page texts that
  promised "live seats" say "live availability".
- **AC-6**: The compare page has no "Current availability" row, and "Available dates" lists dates
  and times without seat counts ("Sold out" when every date is full).

### Trip page

- **AC-7**: The photos and videos are a collage at the top of the trip page (the existing mosaic from
  1024px, the swipe carousel on phones), above the title, breadcrumb, place, and agency, which now
  sit on the white page. The first tile is the page's only preload (spec 0018 AC-18 moves with it).
  The tabs bar still appears once the collage scrolls away.
- **AC-8**: The booking card starts with the Reserve box: light blue (`sky`) ground, the total and
  "for N travellers" on the start side, Reserve Now (primary) on the end side; the hint line ("Pick a
  date", "Checking your browser", the hold time) and any error sit right under it. On phones the box
  is the sticky foot of the booking sheet. The phone's fixed bar has the same ground and a primary
  button. The dark price card leaves the sticky card; the price block shows in the main column at
  every width.

### Saved checkout details (signed in tourists)

- **AC-9**: Table `public.tourist_details` (user id, full name, phone, nationality, updated at):
  one row per tourist, deleted with the account (foreign key cascade), RLS on with no direct
  privileges for `anon` or `authenticated`. `api.my_details()` returns the caller's row and
  `api.save_my_details(name, phone, nationality)` writes it, both only for a caller that
  `private.tourist_email()` accepts (the My bookings test); the database checks the same rules as the
  checkout form (name 1 to 120 characters without control characters, phone `+` and 8 to 15 digits,
  nationality a 2 letter code).
- **AC-10**: At checkout a signed in tourist sees the email field filled with the account email and
  read only; with saved details, the name and nationality are filled and read only, the phone filled
  and editable; a note says "From your account. Change it in Settings." Other travellers' names stay
  editable. The server applies the same: the account email always, and the saved name and
  nationality when there are any, whatever the form sent. After the details are stored on the
  booking, the server saves the name, phone, and nationality to the account (a failure is logged and
  never stops the payment). A guest's checkout is unchanged.
- **AC-11**: Settings (`/account`) has "Your details": the saved name, phone, and nationality, with a
  form to change them (same rules and messages as checkout). Without saved details it says they are
  saved with the first booking and offers the form anyway.

### Cancellation requests

- **AC-12**: Table `public.cancellation_requests` (booking, reason, how it came: `link`, `browser`,
  or `account`, the account's user id when signed in, status `PENDING`, `APPROVED`, `DECLINED`, or `CLOSED`, the
  decline note, created, decided at and by). At most one `PENDING` per booking (unique index). RLS on;
  admins may read; nobody writes directly. Writers:
  - `api.request_cancellation_by_token(booking id, via, reason)`, service role only: the server has
    checked the link (`link`) or checkout cookie (`browser`) first and passes the booking it opened;
  - `api.request_cancellation_by_account(user id, reference, reason)`, service role only: the server
    read the user from the verified session and passed the My bookings test; the function checks that
    the user's proved email is the booking's lead email again;
  - both refuse unless the booking is `CONFIRMED` and before departure (`booking_not_cancellable`),
    with an open request (`request_pending`), or after 3 requests (`too_many_requests`); the reason is
    plain text of 1 to 500 characters, never a system code, without hidden characters; each writes
    `booking.cancellation_requested` to the audit log (actor role `tourist`, no reason text) in the
    same transaction;
  - `api.admin_decline_cancellation_request(request id, note)`, admins only, the booking locked
    first: `PENDING` to `DECLINED` with the note (plain text, 1 to 500), audited
    `booking.cancellation_declined`;
  - a trigger on bookings: when a booking becomes cancelled or completed, its `PENDING` request
    becomes `APPROVED` for a customer cancel, else `CLOSED`, with the time and the acting user;
  - `api.admin_cancel_booking` counts a customer cancel from the open request's arrival (Terms 16.5).
- **AC-13**: The booking page (confirmed, before departure) has a "Cancel this booking" card for
  every way the page opens: the refund that would apply now, or with an open request the one that
  applied when it arrived (full refund of EGP X before the line, in Egypt time; no refund after it), a reason box and "Request cancellation", a line saying Leal reviews
  it and emails when it is cancelled, and the WhatsApp "Contact support" link (only with a number).
  With an open request: "Cancellation requested on <date>. We're reviewing it." With a declined last
  request: its note, and the form again while fewer than 3 were sent. The server action re-checks
  access exactly as the page does (failed token checks counted, rule 9), then calls the matching
  writer. The page never shows the reason back.
- **AC-14**: Admin: the bookings page lists open cancellation requests (reference, trip, departure,
  requested at) linking to each booking; the booking page shows the request (reason, when, how,
  status; for `link`, a caution that a forwarded link can ask) with a Decline form, and its cancel
  panel opens with "The tourist", a neutral reason, and the outcome measured at the request's
  arrival. The settlements page marks a booking with an open request.
- **AC-15**: After a request is stored: for a `link` request, the notice email to the booking's lead
  email (above; idempotency key `<request id>:cancellation_request_notice`, sent before the alert);
  an ops alert email to the team (reason `cancellation_requested`, the reference and the admin link,
  no personal data; idempotency key `<booking id>:cancellation_request:<request id>`); and the server
  event `cancellation_request_sent` (no personal data). Failures are logged and never undo the
  request.

### Housekeeping

- **AC-16**: `scripts/g3/` and `scripts/showcase/run.mjs` erase `cancellation_requests` with
  bookings, and the G3 count shows both new tables (`tourist_details` goes with the auth users).
- **AC-17**: Tests: pgTAP for both tables (RLS, privileges, every refusal, the trigger, audit rows);
  unit tests for the new schemas and actions; e2e: seat counts read through the public departures API
  instead of the page, a request from the booking link confirmed by the admin (the audit log free of
  the reason; the notice email sent without it), a request from the browser that booked declined (no
  notice), a request from the account, and a
  signed in tourist's locked checkout fields.
