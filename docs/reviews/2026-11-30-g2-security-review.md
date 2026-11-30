# Gate G2 second independent security review (2026-11-30)

Fresh context `security-reviewer` (Opus), read only, did not write the code. Scope set by the G2 row
of `context/build-plan.md`: **agency portal, cancellation and refund, booking access (rule 9)**. The
admin two step login has its own reviews (`2026-11-30-g2-two-step-*`).

**Checkout:** `pos/g2-gate` at `45cabf9` (`main` `6060dc7` plus the brief tests 8 and 9 journeys).
Not a diff review: the merged code of the three areas was read. Nothing was run.

**Read:** `AGENTS.md`, `context/project-overview.md` §4, `context/architecture.md` (trust boundaries,
single doors, staff auth, checkout/payment/booking, agency portal, admin operations), spec 0007's G2
items, brief §19 and §43. Migrations `agency_portal` and `agency_bookings_reference_any_time` in full;
in `admin_operations` the settlement guard, `confirming_payment_refunded`, the bookings, payments, and
refunds guards, `apply_refund_result`, the settlement triggers, `operations_tick`,
`admin_cancel_booking`, grants and policies; in `payments` `apply_payment_result`, `refund_requested`,
`refund_request_failed`; in `checkout_holds` the seat counts and checkout functions; the staff auth
helpers; `is_admin` in `admin_two_step`; every policy and grant. Server code: `src/lib/portal/*`, the
portal page guards, `src/lib/admin/operations-actions.ts` and schemas, `src/lib/bookings/*`
(cancellation, payment flow, recheck, tokens, booking page, queries, actions, rate limit, client
address, notifications, webhook), `src/lib/payments/events.ts`, the webhook routes, the checkout status
route, `/bookings/[reference]/open`, the booking and return pages, `BookingActions`,
`src/instrumentation-client.ts`. New test code `e2e/brief-cancellations.spec.ts` and `departWithin`.
Earlier reviews: pos-07 security, pos-11, G1 security, pos-05 payment.

**Verdict:** no critical or major finding; nothing marked fix before merge. The database layer holds
rules 1, 3, 5, 6, 7, and 8 in all three areas.

## Confirmed vulnerabilities

**S1 (minor; fix before merge: no, before G3 and live XPay).** A refund XPay reports as failed can
never be completed in the app. `requestRefund` stores XPay's refund id (`refund_requested`), then marks
it failed and alerts for a manual refund. The manual refund's signed webhook (a new provider id)
cannot match our refund (`admin_operations.sql` 701-705: `r.provider_refund_id is null or
p_provider_refund_id is null or r.provider_refund_id = p_provider_refund_id`), cannot create a new one
(the payment is `REFUND_PENDING`, not `PAID`, line 711; `refunds_payment_key` allows one per payment),
so the outcome is `noop` and the event is stored as `duplicate` (739-742); redeliveries are dropped.
The recheck only polls the failed id. Refund and payment stay `REFUND_PENDING`; fixing them needs ad
hoc SQL, which AGENTS.md forbids. Same family: a dashboard refund adopted from `refund.created` that
later fails only alerts (`payment-flow.ts` `refund_failed`), and the held settlement can never be
released (`settlement_refunded`), so the agency is never paid through the app for a still confirmed
booking. Admin cancels make this likelier (every agency or Leal cancel refunds). No double refund or
false `REFUNDED` is possible (rule 8 holds): a stuck state, not a money leak. Fix: let
`apply_refund_result` adopt a full amount provider refund when our pending refund's provider id is
known failed (a `provider_failed_at` mark), or a service role re-request path; let `refund_failed`
move a dashboard adopted refund back.

## Likely issues

**L1 (note, tests only; fixed on this branch).** `departWithin` (`e2e/support/db.ts`) disabled the
guards on departures, then bookings, then settlements, one lock at a time, while another worker's
`apply_payment_result` locks bookings, payments, departures: opposite orders can deadlock under
`--workers=2`. Local only (`--local`). `operations_tick()` runs over the whole local database
(harmless: only due rows move).

## Missing guardrails

**S2 (note; owner decision, spec 0007 asks G2 to rule on it).** Tourist contact reads by agencies
(`agency_bookings`) are not audited: an agency login can page through every booking in the 168 hour
window, 100 rows a call, unthrottled, with lead name and phone, leaving no trace. Rule 7 does not list
reads, so acceptable for the pilot. Cheap guardrail: one `audit_log` row per call that returned a
contact (agency, user, count, view).

**S3 (note).** Booking link tokens cannot be revoked by anyone: the bookings guard refuses any
`token_version` change (`admin_operations.sql` 380). Links never expire; the view cookie lasts 60 days.
G1 deferred revocation to position 10, which now comes after launch, so the pilot launches without a
way to revoke a leaked link. Impact low: the page shows no PII (trip, pickup, itinerary). Fix: an
admin only, audited `api.revoke_booking_link` that bumps `token_version`, before G3.

**S4 (note).** Failed checkout cookie checks are not counted (`/api/checkout/<ref>/status`, the
checkout and return pages, `payBooking`, `cancelReservation`, all via `loadCheckoutBooking`); only
`/bookings/<ref>` and `/open` consume the limit. A 256 bit HMAC and one 404 for every failure make it
a gap against the letter of rule 9, not an exploit. Fix: count a presented but wrong cookie under the
same `link:` key.

**S5 (note).** The refund percent is decided at the admin's click (`clock_timestamp()`), not when the
tourist asked: a tourist who asked 30 hours out and is handled 20 hours out gets 0 % unless the admin
ticks "Refund in full anyway". Whether 100 % came from the rule or the override is not stored (the
audit copies status and reason only). Fix: record the override (a refund reason variant or an
automatic booking note in the same transaction); consider entering the request time.

**S6 (note).** The admin's free text `cancellation_reason` is copied into the append only `audit_log`
(`bookings_audit`): a pasted phone or email stays forever. Fix: a warning on the form like the notes
form has, or audit its length or hash instead.

## Checked and sound

- **Agency portal.** The five `api.agency_*` functions are definer, empty `search_path`, scoped to
  `private.my_agency_id()` (empty for admins, temporary password logins, disabled users or agencies),
  `authenticated` only. `agency_bookings` filters on the guard fixed `agency_id`; lead name and phone
  only for confirmed or completed, never in recent, only until 168 hours after departure; email,
  nationality, other travelers, payments never. Agencies hold no grants on bookings, travelers,
  payments, refunds, settlements, or contacts. Rule 1: `agency_set_departure_seats` locks the
  departure with the ownership check, uses `clock_timestamp()` for departed, reads the floor under the
  lock; `guard_departures` re-checks it and lets an agency change only `allocated_seats`; no lock
  order cycle with hold or confirm. Rule 7: `departure.updated` audited in the same transaction. The
  action runs `requireStaff({role:"agency"})`, Zod, then the RPC on the user's session; every page
  repeats `requireStaffPage`; the pos-07 `generateMetadata` fix holds.
- **Cancellation and refund.** `admin_cancel_booking` needs `is_admin()` (aal2 and a live session);
  the percent is recomputed in SQL from the snapshot (customer strictly before the line 100, inside 0
  unless override, agency or Leal 100); the client's percent is only compared (`outcome_changed`).
  Repeat cancels refused; cancel and webhook serialized by the booking then payment lock order; a
  payment refunded outside the app gets no second refund; one refund per payment. The admin branches
  of the guards need the transaction local `leal.admin_cancel` marker; admins hold no write grants;
  system inserts of `booking_cancelled` refused. `REFUNDED` only from a signed event, the provider's
  server answer, or a lookup (rule 8); partial dashboard refunds ignored. Settlements held or flagged
  after payout; settled is final; brief state sets only; nothing moves money (rules 5, 6). Every pos-11
  fix holds. The reason is never emailed.
- **Booking access.** 256 bit HMAC tokens with distinct labels, constant time compare, never stored;
  the link token only views; the 24 hour checkout cookie acts; the payment cancel URL has its own HMAC.
  `/open` moves the token into an httpOnly `__Host-` cookie with a relative 303, `no-store`,
  `no-referrer`; old `?token=` links redirect before render. The failed check limit is peeked then
  consumed per address hash and reference (`x-real-ip`). One 404 for every failure; the booking page
  selects no PII; a cancelled booking's page shows only who cancelled, the refund line, the reference.
  PostHog, Sentry events and replay scrub the token; replay is off on sensitive addresses. A checkout
  cookie on a cancelled booking does nothing. The webhook verifies before parsing; the fake route is
  404 on deployments.

## Disposition (2026-11-30)

| ID | Severity | Fix before merge | Done |
|---|---|---|---|
| S1 | minor | no | Blocker added for G3 / live XPay (tracker) |
| L1 | note | no | Fixed on `pos/g2-gate`: the helper writes in replica mode (no DDL locks), as pgTAP's `move_departure` does (slice review R3) |
| S2 | note | no | Owner decision (tracker open question) |
| S3 | note | no | Before G3 (tracker) |
| S4 | note | no | Follow-up (tracker) |
| S5 | note | no | Follow-up (tracker) |
| S6 | note | no | Follow-up (tracker) |
