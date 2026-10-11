# Verify: Departures, checkout holds, and XPay payment · spec 0004 · written 2026-10-09

_Steps derived from spec 0004 acceptance criteria and its Value sourcing table. `/check verify` runs these per slice; `/test` locks the durable ones. Run locally: `npm run db:start`, `npm run db:env`, `npm run db:seed`, `npm run dev` with `PAYMENT_PROVIDER=fake`, `EMAIL_PROVIDER=outbox`, and Cloudflare's always passing Turnstile test keys; sign in as `admin@leal.local`. Use a published trip with a child price for the steps below._

## Slice 03: departures and live seats

- [ ] Trip editor: set child price 900 with age 11 → saved; set the price alone → "child_price_incomplete" message; child price above the adult price → refused → AC-8
- [ ] Departures section: add 3 dates at 07:00 with 10 seats → three rows, Cairo time, allocated 10, confirmed 0, held 0, available 10 → AC-1, AC-2, AC-6
- [ ] Add a batch including yesterday → nothing saved, the message names yesterday's date; add a date that already exists at 07:00 → refused with that date → AC-1, AC-2
- [ ] Lower seats to 3 → saved; raise to 501 → refused; lower to 0 on an empty departure → allowed → AC-3
- [ ] Change the time of an empty departure → saved; cancel it with confirmation → status Cancelled, read only → AC-4, AC-5
- [ ] `/trips/<slug>` at 390px: Dates shows chips "Fri 16 Oct · 07:00 Egypt time" style, "10 seats available", the one with 3 seats says "Only 3 seats left", the cancelled one is gone, a departure 20 hours away never appears → AC-7
- [ ] Price row and price card: "EGP 1,500 per adult" and "EGP 900 per child (up to age 11)"; a trip without a child price still says "per person" → AC-8
- [ ] Pick a date, set 2 adults and 1 child → total "EGP 3,900" plus the on site fees line; the steppers stop at 10 travelers or the seats available; adults cannot go below 1; Reserve Now enabled once the Turnstile check passes (slice 03 alone showed "Booking opens soon") → AC-9
- [ ] `/ar/trips/<slug>`: chips right to left, Western digits, arrows mirrored, Egypt time label in Arabic → AC-7
- [ ] Anonymous REST probe: `select` on `departures` refused; `rpc/trip_departures` with header `Content-Profile: api` for a draft trip returns nothing; `rpc/create_departures` and `rpc/admin_trip_departures` refused → AC-7
- [ ] Audit page, filter Departures: created, updated (seats 10 → 3), cancelled, each naming the trip and the Cairo time; `trip.updated` shows the child price → AC-8, AC-10

## Slice 04: checkout hold

- [ ] Pick a date with 10 seats, 2 adults → Reserve Now → lands on `/checkout/BK-XXXXXX` with a running countdown near 10:00; the trip page in another tab now shows 8 → AC-13 (brief test 1), AC-14
- [ ] Checkout page shows the trip, agency, Egypt time, 2 × EGP 1,500, total EGP 3,000, mandatory fees paid on site with units, the cancellation rules, "By paying you accept the cancellation policy", Cancel reservation; summary collapses on a phone → AC-14
- [ ] Form: lead name, email, phone `+20 100 123 4567` (stored `+201001234567`), nationality from the country list (Arabic names on `/ar`), second traveler's name with "Adult" preset; a phone without `+` and a bad email show field errors → AC-15
- [ ] Open the checkout URL in a private window (no cookie) → 404 page → AC-14
- [ ] Set `hold_expires_at` to the past in the database → the page shows "Your seat reservation expired. Please check availability again."; the trip page shows 10 again → AC-16 (brief test 3)
- [ ] Cancel reservation → seats back at once, `checkout_abandoned` sent without personal data → AC-16, AC-20
- [ ] Six Reserve Now attempts within 10 minutes → the sixth says to try later; a third active hold → refused → AC-12
- [ ] Switch to Cloudflare's always failing test secret → Reserve Now says "We couldn't verify your browser. Please try again." and no booking row appears → AC-11
- [ ] Try 4 seats on a date with 3 available → "Only 3 seats are still available for this departure." → AC-13
- [ ] Admin departure page: the booking shows with reference, status, counts, total, lead details masked from recording; an ended hold says "Expired" → AC-19
- [ ] Run `select private.purge_abandoned_checkouts(7)` after moving an unpaid hold's end to 8 days ago → travelers and contacts gone, row kept, `details_erased_at` set; a 6 day old one untouched → AC-17
- [ ] Anonymous and agency REST probes on `bookings`, `booking_travelers`, `rate_limits`, and `rpc/checkout_create_hold` → all refused → AC-18

## Slice 05: payment and confirmation

- [ ] Fill details → Pay EGP 3,000 → fake provider redirect → post the signed fake callback (paid) → return page "Confirming your payment" → booking page "Booking confirmed" with reference, trip, agency, Egypt time, travelers, total paid, pickup and "Pickup time is the departure time", itinerary, on site fees, cancellation rules, Share, print layout; no email, phone, or nationality on the page → AC-21, AC-23, AC-27, AC-28
- [ ] `.outbox/`: one confirmation email in the booking's language (HTML and text) with the link; one ops email with no tourist name, email, phone, or nationality → AC-29
- [ ] Post the same callback again → nothing changes, one `payment_events` row → AC-22
- [ ] Post a callback with a wrong signature, one 6 minutes old, and one with the wrong mode → 400, nothing changes → AC-22
- [ ] Payment cancelled (fake failed callback or cancel URL) → "Payment was not completed. Your card was not charged." with attempts left; pay again works; after the third failure → "Contact support"; after the hold ends the seats are back and nothing is confirmed → AC-21, AC-25 (brief test 4)
- [ ] Late paid with seats free (hold moved to the past, then paid callback) → confirmed; late paid after the seats were sold to someone else → booking page and email say a full refund of EGP X is on its way; booking `ADMIN_CANCELLED` by `system`, payment `REFUND_PENDING`, refund created → AC-24
- [ ] Two paid callbacks for two sessions of one booking → second refunded, booking still confirmed → AC-26
- [ ] Paid callback with a different amount → refunded with `amount_mismatch`, Sentry alert → AC-24
- [ ] Booking page with a wrong token → 404; response header `Referrer-Policy: no-referrer`; page `noindex` → AC-28
- [ ] With only the link token (no cookie): the booking page opens, but the checkout page, `cancelReservation`, `payBooking`, and the status route all refuse → AC-14, AC-28
- [ ] Press Back on the fake payment page while the payment is open → checkout shows "Continue to payment" and Cancel reservation; details are filled back after a failed attempt → AC-14
- [ ] Open the return URL in a private window → neutral "Check your email" page with no booking data → AC-27
- [ ] Mark a payment `FAILED` (cancel), then post a paid callback for its session → confirmed if the hold is active or seats are free, else refunded → AC-24
- [ ] Move a departure's time after an unpaid hold expired, then post a paid callback for that hold → refunded with `departure_unavailable` → AC-24
- [ ] With `NEXT_PUBLIC_SUPPORT_WHATSAPP` set, "Contact support" opens `wa.me/<number>?text=Hi, I need help with booking BK-...`; unset shows the coming soon line → AC-31
- [ ] Unpublish the trip while a hold is active → new Reserve Now refused; the existing hold pays and confirms; ops alert email names the reference → AC-34
- [ ] `POST /api/cron/reconcile-payments` without the secret → 401; with it, a `PENDING` payment older than 35 minutes is looked up and applied, a refund with no XPay id older than 5 minutes is requested again only after the refunds list shows none, and an unsent confirmation email from the last 3 days is sent → AC-30
- [ ] `select private.reconcile_tick()` on the local database (no Vault entries) does nothing; `cron.job` lists the 10 minute and daily jobs → AC-17, AC-30
- [ ] Admin departure page shows payment attempts and refunds; audit page filters Bookings, Payments, Refunds show each state change by reference with actor `system` and no personal data → AC-32, AC-36
- [ ] PostHog (if configured): `payment_attempted` from the browser, `payment_succeeded` and `booking_confirmed` from the server under the same person, no personal data; replay of the checkout page shows masked inputs → AC-33
- [ ] A preview deployment without `XPAY_SECRET_KEY` or with `PAYMENT_PROVIDER=fake` fails loudly instead of taking payments → AC-35
- [ ] XPay test mode (owner account, preview): pay with test card `5123 4500 0000 0008` expiry `01/39` → confirmed through the return page lookup or webhook; expiry `05/39` → declined handled as AC-25 → AC-21, AC-22, AC-25

### Added after the slice 05 build (2026-10-11)

_Locally the fake provider's page `/api/payments/fake/<session>` has Pay, Pay without webhook, Fail, Cancel, and Deliver the last event again. `npm run test:e2e` already runs the first group in `e2e/payment.spec.ts`._

- [ ] Pay → fake page → back to `/checkout/<ref>` → "Your payment is still open" with "Continue to payment" and no form; Continue opens the same session → AC-14
- [ ] Pay without webhook → return page "Confirming your payment" → after about 5 seconds a `?lookup=1` status call → booking page "Booking confirmed" → AC-27
- [ ] Cancel on the fake page → `/checkout/<ref>?payment=cancelled&ct=<cancel token>` redirects to `/checkout/<ref>` with "Payment was not completed. Your card was not charged." and the attempts left; the payment is `FAILED` with `cancelled` → AC-25
- [ ] Fail on the fake page (expired event) → same notice; the payment is `FAILED` with `expired` → AC-25
- [ ] Deliver the last event again → booking unchanged, one confirmation email in `.outbox/` → AC-22
- [ ] Two payments, then expire the hold in the database, another tourist takes the seats, then Pay the older session → booking page and email say a full refund is on its way; ops alert "Action needed: <ref> automatic refund (seats_unavailable)" → AC-24
- [ ] Admin departure page: Payments column lists each attempt ("Not completed", "Paid", with times and reasons), Refund column shows status, amount, and reason → AC-36
- [ ] Pay, then let the hold end before paying (set `hold_expires_at` in the past), then "Pay without webhook" → return page waits (never "expired"), the server lookup confirms or refunds → booking page; the checkout page meanwhile says "Your seats are no longer held..." with Continue to payment → AC-24, AC-27
- [ ] A payment left `CREATED` for over 60 seconds (set `created_at` back) → the checkout page shows the form; Pay or Cancel works → AC-21
- [ ] 30 wrong tokens for one booking from one address in 10 minutes → the next request for that booking from there, even with the right token, is the 404 page until the window ends; another booking from the same address still opens → AC-28
- [ ] Two paid sessions for one booking → the second is refunded and the tourist gets "Your extra payment for BK-... is being refunded" → AC-26
- [ ] Unit: `npx vitest run src/lib/payments src/lib/email src/lib/bookings` (adapter payloads and signatures, templates, payment flow, webhook handler, recheck rules, notifications) → AC-21 to AC-30

### Added after the G1 security review (2026-10-11)

_Fixes from `docs/reviews/2026-10-11-g1-security-review.md`. `e2e/payment.spec.ts` covers the link flow._

- [ ] The confirmation email's link is `/bookings/<ref>/open?token=...`; opening it in a fresh browser lands on `/bookings/<ref>` with no `token` in the address bar, `Referrer-Policy: no-referrer`, and an httpOnly `leal_bv_<ref>` cookie; that cookie cannot open the checkout page or the status route → AC-28, rule 9
- [ ] An old link `/bookings/<ref>?token=...` goes through `/open` and ends on the clean address; `/open?token=wrong`, `?token=wrong`, and a bare `/bookings/<ref>` are the 404 page → AC-28
- [ ] PostHog and Sentry replays of a booking page opened by link: no `token=` anywhere in the snapshot payloads (Meta event `href`) → AC-33
- [ ] `/checkout/<ref>?payment=cancelled` without `ct`, or with a wrong one, redirects to the clean checkout page and leaves the open payment alone → AC-25
- [ ] A seventh Pay from one address within 10 minutes → "Too many attempts. Please try again in N minutes."; nothing reaches the provider → AC-21
- [ ] Response headers on any page: `Content-Security-Policy` (no `unsafe-eval` on a production build), `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Permissions-Policy`, `Strict-Transport-Security`; Turnstile, staff sign in, and media uploads still work with no CSP errors in the console
- [ ] On a deployment (and `next start` without `LEAL_LOCAL_RUN=1`): the checkout and view cookies are named `__Host-leal_ck_<ref>` / `__Host-leal_bv_<ref>`; the fake provider, outbox, test keys, and the local HMAC secret are refused
- [ ] A payment `FAILED` with `cancelled` in the last 48 hours that XPay reports paid → the recheck applies it (confirm or refund) → AC-30
- [ ] A refund row with no `requested_at` → the recheck lists XPay's refunds first and adopts a matching full refund instead of asking again → AC-30
- [ ] A partial refund made in the XPay dashboard (`refund.created` or `charge.refunded` below the captured amount) → nothing recorded, ops alert "Partial refund made outside the app: not recorded" → rule 5

## Value sourcing checks

- [ ] A departure entered as 16 Oct 07:00 is stored as `2026-10-16 04:00:00+00` (Cairo UTC+3 in daylight saving) and shown as 07:00 in both languages → value sourcing (Cairo time)
- [ ] Booking snapshot: change the trip price during an active hold → the checkout total and the XPay amount keep the snapshot → value sourcing (prices, rule 2)
- [ ] `bookings.commission_bps` equals `platform.commissionBps` (0) → value sourcing (commission, rule 6)
- [ ] `client_hash` is a 64 character hex string, never an address; cleared after confirmation → value sourcing (address hash)
- [ ] XPay request body (adapter unit test): two line items for adults and children in piasters, `currency` `EGP`, `paymentMethodTypes` `card` and `valu`, `expiresAfterMinutes` 30, `locale` from the booking, return URL from `appOrigin()` with `{CHECKOUT_SESSION_ID}` → value sourcing (XPay session)
- [ ] The purge job's retention in the migration equals 7 days → value sourcing (retention)
