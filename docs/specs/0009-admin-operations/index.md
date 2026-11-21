# 0009. Admin operations: booking search, payments, settlement, notes, admin cancel

**Date**: 2026-10-14
**Status**: Accepted (ratified by owner 2026-10-17)

> Decision history (context, options considered, rationale, calls made without asking, cross check): [rationale.md](rationale.md).

## Summary

Admins get the tools to run bookings day to day. They can find any booking by reference, customer, agency, trip, date, or status, open it with its payments, refunds, settlement, and internal notes, and see all payments by status. Each confirmed booking gets a settlement record that becomes eligible 24 hours before departure, and the admin marks it paid by hand with a transfer reference (no money moves automatically). Admins can also cancel a confirmed booking for the customer, the agency, or Leal: the seats free at once and the refund follows the brief's policy through the existing XPay refund path; any refund of a booking, including one made in the XPay dashboard, stops its settlement from being paid.

## Requirements

**User stories**:
- As an admin, I want to find a booking from whatever the tourist or agency tells me, so I can answer them fast.
- As an admin, I want to see every payment by status, so I can spot stuck or failed ones.
- As an admin, I want a settlement record per booking with its amount and state, so I know what we owe each agency and can mark it paid.
- As an admin, I want to leave internal notes on a booking, so the team learns from real problems (brief §39).
- As an admin, I want to cancel a booking and refund it by the policy, so the seats return and the tourist gets their money without me working in two systems.

**Acceptance criteria**:

*Booking search and detail*

- **AC-1**: The admin nav gains Bookings, Payments, and Settlements. `/admin/bookings` lists bookings 50 per page (`PAGE_SIZE` in `src/lib/admin/paging.ts`, the existing `Pagination`), newest created first, then reference, with a GET filter form: reference (any case, `BK-` optional, exact); customer (one field: a value containing `@` matches the lead email exactly, lowercased; a value with at least 7 digits once spaces, `+`, `-`, and brackets are removed matches when the lead phone's digits end with its last 9 digits, so `010…` finds `+2010…`; anything else matches a lead traveler name containing it, any case, with `%`, `_`, and `\` escaped); agency (select); trip (select, narrowed by the agency when set); departure date from and to (Cairo calendar dates, inclusive, compared as `(departs_at at time zone 'Africa/Cairo')::date`); and status (each brief §20 state plus "Expired": `CHECKOUT_HOLD` and `PAYMENT_PENDING` match only bookings that are not expired, "Expired" only expired ones). With no status picked, expired holds are left out. Invalid values are dropped silently. Each row shows reference (link to the detail page), trip, agency, departure in Egypt time, travelers, total in EGP, status (an expired hold reads "Expired"), the latest payment's status, and created time. Empty state: "No bookings match." with "Clear filters".
- **AC-2**: "Expired" means the same in SQL and in code: a `CHECKOUT_HOLD` or `PAYMENT_PENDING` booking whose `hold_expires_at` has passed and for which no open payment exists (open: `PENDING`, or `CREATED` younger than 60 seconds), exactly `holdEndedWithoutPayment` in `src/lib/bookings/status.ts`. A pgTAP case and a unit case over the same fixtures agree.
- **AC-3**: `/admin/bookings/<reference>` shows: reference, status, created and confirmed or cancelled times, the initiator (`cancelled_by`), the admin who acted (from the audit entry), and the reason (a system reason through its label, an admin reason as escaped text); trip (link to the admin trip), agency, departure in Egypt time; adults, children, adult and child price, total, commission, mandatory fees paid on site (all from the booking snapshot); the lead traveler's email, phone, and nationality and every traveler's name (masked from recording, never logged; "Erased" when the purge cleared them); every payment and refund (the existing departure page rows); the settlement panel (AC-9); notes (AC-10); the cancel panel (AC-11); and "Audit history", a link to `/admin/audit?booking=<reference>`, which lists every entry for the booking, its payments, refunds, and settlement. When the booking is `CONFIRMED` but its confirming payment (AC-11) is `REFUND_PENDING` or `REFUNDED` from a refund made outside the app, the page shows "Refunded in XPay while still confirmed. Cancel the booking to free its seats." An unknown reference renders the admin 404. The existing admin departure page shows admin reasons as escaped text and gains the `booking_cancelled` refund reason label.

*Payments view*

- **AC-4**: `/admin/payments` has tabs All, Pending, Paid, Failed, Refund pending, Refunded (brief §24), each with its count, and lists payments newest first, then id, 50 per page: booking reference (link), amount (the paid amount when paid, else the requested amount) in EGP, provider, status, created time, paid or failed time, and the failure reason in words. `CREATED` payments appear under Pending.

*Settlement*

- **AC-5**: Every booking that reaches `CONFIRMED`, by any path, gets exactly one settlement in the same transaction (trigger on bookings): gross = the booking total (pgTAP checks it equals the confirming payment's paid amount, which `apply_payment_result` guarantees), commission = `floor(total × commission_bps / 10000)` from the booking's snapshot, amount = gross − commission, EGP, `eligible_at` = booking `departs_at` − 24 hours, status `ELIGIBLE` when `eligible_at` has already passed, else `NOT_ELIGIBLE`. The migration backfills one settlement for every existing `CONFIRMED`, `COMPLETED`, or admin cancelled booking that has a confirming payment, with the same rules, and creates it `HELD` with reason "Booking refunded" and `booking_refunded_at` when that payment is already `REFUND_PENDING` or `REFUNDED`. Mandatory fees paid on site are never part of it.
- **AC-6**: A database job (`private.operations_tick()`, pg_cron every 15 minutes, no network) moves `NOT_ELIGIBLE` settlements to `ELIGIBLE` once `eligible_at` has passed (whatever the booking's status, since a customer cancel without refund still owes the agency) and moves `CONFIRMED` bookings to `COMPLETED` once `departs_at` + 24 hours has passed, each audited with actor `system`, locking rows in id order. It exists in every database (pg_cron is already installed by `checkout_holds`).
- **AC-7**: A trigger on `payments` holds the money back whenever a booking's confirming payment moves to `REFUND_PENDING`, whatever caused it (admin cancel, a refund made in the XPay dashboard and adopted by the recheck): a settlement in `NOT_ELIGIBLE`, `ELIGIBLE`, or `HELD` becomes `HELD` with reason "Booking refunded" and `booking_refunded_at` set; one in `PROCESSING` or `SETTLED` keeps its state, gets `booking_refunded_at`, and shows "Refunded after payout". A refund of a duplicate payment (refund reason `duplicate_payment`) never touches the settlement. The after payout case raises an ops alert (`refunded_after_payout`, carrying the reference only) from the code path that saw it (cancel action or recheck).
- **AC-8**: Admin settlement moves, enforced by the settlement guard: `ELIGIBLE` → `PROCESSING`; `ELIGIBLE` or `PROCESSING` → `SETTLED` (requires a payout reference, 1 to 120 characters, and a paid on date between the booking's creation date and today in Cairo); `NOT_ELIGIBLE`, `ELIGIBLE`, or `PROCESSING` → `HELD` (requires a reason, 1 to 500 characters); `HELD` → released (to `ELIGIBLE` when `eligible_at` has passed, else `NOT_ELIGIBLE`; `processing_at` and `hold_reason` cleared). Refused with `settlement_refunded` when `booking_refunded_at` is set, for process, settle, and release. `SETTLED` is final. Nothing becomes `PROCESSING` or `SETTLED` before `ELIGIBLE` (brief §18). No money moves; the record only reflects what an admin did by hand (rule 6). Audited columns: `booking_id`, `status`, `hold_reason`, `payout_reference`, `paid_on`, `booking_refunded_at`, `amount_piasters` (entries `settlement.<status>`). `booking_refunded_at` is never in the column grant admins can update, so only the payments trigger sets it.
- **AC-9**: `/admin/settlements` lists settlements 50 per page, ordered by `eligible_at`, then reference, with filters status (default `ELIGIBLE`), agency, and departure date from and to (as AC-1); each row shows booking reference (link), agency, trip, departure in Egypt time, gross, commission, amount, status, eligible from, payout reference and paid on when set, and "Refunded after payout" in red text when flagged. With an agency filter the page shows the total of the filtered list: "<status> for <agency>: EGP X (N bookings)". Rows have checkboxes and bulk actions Mark processing, Mark settled (one reference and date), Hold (one reason), and Release, for at most 100 rows of one agency at a time (`mixed_agencies` otherwise); the whole batch succeeds or nothing changes; an id that is unknown or repeated refuses the batch with `not_found`; a refusal names the first failing booking by reference order. The booking detail page has the same actions for its one settlement.

*Notes*

- **AC-10**: Admins add internal notes to any booking from its detail page: plain text, 1 to 1000 characters, shown newest first with the author's display name (or "Former staff member" when the staff row is gone) and time, rendered escaped (rule 11). Notes are never edited or deleted (the database refuses), never shown to agencies or tourists, and never sent to analytics or error reports.

*Admin cancel*

- **AC-11**: The confirming payment of a booking is its `PAID` payment, else its `REFUND_PENDING` or `REFUNDED` payment whose refund reason is not `duplicate_payment`. Only a `CONFIRMED` booking whose departure + 24 hours has not passed can be cancelled, only by an admin, from its detail page. The admin picks who cancels (Customer, Agency, Leal) and types a reason (1 to 500 characters, internal). The page states the outcome before confirming, computed with the same rule the database uses: customer when the cancel time is strictly earlier than `departs_at` − `free_cancellation_hours` (booking snapshot; "more than 24 hours", so exactly at the line is no refund): full refund; customer otherwise: no refund, with a "Refund in full anyway" checkbox (ignored when the rule already gives a full refund); agency or Leal: full refund. When the confirming payment is already refunded outside the app, the outcome reads "Already refunded in XPay; no new refund". A confirmation dialog repeats the outcome and the amount.
- **AC-12**: `api.admin_cancel_booking(p_booking_id, p_initiator, p_reason, p_full_refund, p_expected_percent)` does it in one transaction, locking the booking, then the confirming payment (no departure lock: freeing seats cannot oversell): it recomputes the percent with `clock_timestamp()` and refuses `outcome_changed` when it differs from `p_expected_percent` (the page then shows the new outcome); sets status `CUSTOMER_CANCELLED`, `AGENCY_CANCELLED`, or `ADMIN_CANCELLED` with `cancelled_by` customer, agency, or admin, `cancelled_at`, and the reason, keeping `confirmed_at`; seats stop counting at once (rule 1); for a full refund on a `PAID` payment, payment → `REFUND_PENDING` and one refund of the whole captured amount with reason `booking_cancelled`, `created_by` the admin; a payment already refunded gets no second refund. The settlement follows through the AC-7 trigger. The audit log names the admin (rule 7). The guards gain matching admin branches: bookings (`CONFIRMED` → the three cancelled states, `confirmed_at` unchanged, `cancellation_email_sent_at` set once and null on insert), payments (`PAID` → `REFUND_PENDING` by an admin only while the same transaction cancels its booking), refunds (insert by an admin only with reason `booking_cancelled` and `created_by = auth.uid()`). Admins keep no table write grant on bookings, payments, or refunds, so these branches are reachable only through the function. Expected refusals: `forbidden`, `not_found`, `booking_not_cancellable`, `invalid_initiator`, `invalid_reason`, `outcome_changed`.
- **AC-13**: After the commit, the action requests the refund through the existing `requestRefund` (idempotent by refund id; failures alert and the recheck retries, then asks for a manual refund after XPay's 24 hours; if a dashboard refund's webhook was lost, the first call may alert before the recheck adopts it), so the page then says "Refund requested" or "Refund requested, not confirmed yet"; never "refunded" until a verified result (rule 8). The tourist gets a cancellation email in the booking's language (new template and `kind` `cancellation`: `Idempotency-Key` `<booking id>:cancellation`, marked through `api.checkout_mark_email_sent` with the new kind in `cancellation_email_sent_at`, wired into `notifications.ts` and retried by a new recheck query for bookings cancelled by customer, agency, or admin; the existing refund notice stays limited to system cancels, so no tourist gets two emails): the reference, trip and date, "Your booking was cancelled by <you / the agency / Leal>", and one of "A full refund of EGP X is on its way to your card. It can take up to N days.", "No refund applies because it was cancelled within 24 hours of departure.", or "Your payment was already refunded.", plus the support line. The tourist booking page shows the same refund line for these cancels. The server sends `cancellation_requested` with the initiator and refund percent (no personal data); `AnalyticsEvent` and the server event type gain it.

*Across*

- **AC-14**: Every admin page in this spec is English, `noindex`, never session recorded, and renders on every request; tourist contacts are masked from recording. `customer` joins the parameters `stripSensitiveParams` removes, so a searched email, phone, or name never reaches PostHog, Sentry, or Vercel Analytics (Vercel's own request logs still record the address; accepted for the pilot).
- **AC-15**: Non admins (agency logins, anonymous) read and write nothing in `settlements` or `booking_notes`; `api.admin_cancel_booking` refuses agencies with `forbidden` and anonymous with `42501`; the new `public` functions revoke PUBLIC and anonymous execute and return nothing for agencies (pgTAP `010` style checks); the agency portal (spec 0007) keeps showing cancelled bookings with their status. pgTAP proves it.
- **AC-16**: End to end, in English at 390 pixels and desktop, on the fake provider: find a confirmed booking by reference and by the lead email; add a note; cancel it as Customer more than 24 hours ahead, see the full refund requested and then refunded through the fake webhook, the seats back on the public trip page, the settlement held as "Booking refunded", and the cancellation email in the outbox; then, with an `e2e/support/db.ts` helper that backdates another booking's `eligible_at` and runs `private.operations_tick()` once, mark its eligible settlement as settled with a reference. Tests never rely on the 15 minute schedule.

## Decision

**Chosen option**: Option 1: Settlement records per booking created by a trigger and held by a payments trigger, a database only job for time based moves, admin writes through RLS and guards, admin cancel as one definer function that admins call with their own session.

**Implementation skills**: `supabase` (`supabase/agent-skills`, `.claude/skills/supabase/`) · `supabase-postgres-best-practices` (`supabase/agent-skills`, `.claude/skills/supabase-postgres-best-practices/`) · `resend` (`resend/resend-skills`, `.claude/skills/resend/`)

## Rationale

Reasoning and options: see [rationale.md](rationale.md).

## Feature design

**Data model sketch** (one migration, `*_admin_operations.sql`):

| Entity | Fields | Constraints |
|---|---|---|
| `settlements` (new) | `id` uuid pk; `booking_id` uuid not null unique → bookings; `agency_id` uuid not null → agencies (equals the booking's, guard); `gross_piasters` int not null ≥ 0; `commission_piasters` int not null ≥ 0; `amount_piasters` int not null = gross − commission; `currency` 'EGP'; `status` text in (`NOT_ELIGIBLE`, `ELIGIBLE`, `PROCESSING`, `SETTLED`, `HELD`); `eligible_at` timestamptz not null; `hold_reason` text 1 to 500 (set iff `HELD`); `booking_refunded_at` timestamptz; `payout_reference` text 1 to 120 and `paid_on` date (both set iff `SETTLED`); `processing_at`, `settled_at` timestamptz; `created_at`, `updated_at` | index (status, eligible_at), (agency_id, status); RLS: admin select and update; column grant `update (status, hold_reason, payout_reference, paid_on, processing_at, settled_at)` to `authenticated`; inserts only by triggers; never deleted; guard never locks the booking |
| `booking_notes` (new) | `id` uuid pk; `booking_id` uuid not null → bookings; `body` text 1 to 1000; `created_by` uuid not null default `auth.uid()`; `created_at` | index (booking_id, created_at); RLS: admin select and insert; guard pins `created_by` and `created_at`, refuses update and delete |
| `bookings` (changed) | add `cancellation_email_sent_at` timestamptz | guard branches of AC-12 (admin cancel) and AC-6 (system `CONFIRMED` → `COMPLETED` after departure + 24 hours) |
| `payments` (changed) | none | guard admin branch (AC-12); new after update trigger holding the settlement (AC-7) |
| `refunds` (changed) | `reason` check gains `booking_cancelled` | guard admin insert branch (AC-12) |

Relationships: booking 1:1 settlement, booking 1:N notes, agency 1:N settlements.

**State transitions**:
- Booking: `CONFIRMED → CUSTOMER_CANCELLED | AGENCY_CANCELLED | ADMIN_CANCELLED` (admin, AC-12); `CONFIRMED → COMPLETED` (job, AC-6).
- Settlement: created `NOT_ELIGIBLE | ELIGIBLE` (or `HELD` in the backfill); `NOT_ELIGIBLE → ELIGIBLE` (job); `ELIGIBLE → PROCESSING → SETTLED`, `ELIGIBLE → SETTLED` (admin); `NOT_ELIGIBLE | ELIGIBLE | PROCESSING → HELD` (admin, or the payments trigger on refund); `HELD → NOT_ELIGIBLE | ELIGIBLE` (admin release, by the clock, never when refunded).
- Payment and refund: unchanged machines; a full refund cancel adds `PAID → REFUND_PENDING` and a new `REFUND_PENDING` refund, completed by the existing paths.

**API surface**:

| Endpoint | Method | Key inputs | Key outputs | Auth | Key errors |
|---|---|---|---|---|---|
| `public.admin_search_bookings(p_reference, p_customer, p_agency_id, p_trip_id, p_from date, p_to date, p_status, p_limit, p_offset)` | RPC, security invoker (RLS applies) | filters as AC-1, `p_status` a brief state or `EXPIRED`, limit clamped 1 to 100 | booking rows of AC-1 + latest payment status + `total_count` | admin session (others get no rows); PUBLIC and anon execute revoked | none |
| `public.admin_payment_counts()` and the payments list (plain select with the admin session) | RPC invoker / select | status filter, paging | counts per status; rows of AC-4 | admin session | none |
| `public.update_settlements(p_ids uuid[], p_action text, p_reference text, p_paid_on date, p_reason text)` | RPC, security invoker | 1 to 100 ids, action `process`, `settle`, `hold`, `release`; locks the rows in id order first | updated rows | admin session (RLS update policy) | `invalid_action`, `too_many`, `not_found`, `mixed_agencies`, `invalid_transition` {reference}, `settlement_refunded` {reference}, `invalid_reference`, `invalid_paid_on`, `invalid_reason` |
| `api.admin_cancel_booking(p_booking_id uuid, p_initiator text, p_reason text, p_full_refund boolean, p_expected_percent int)` | RPC, security definer, granted to `authenticated`, body checks `private.is_admin()` | as named | outcome, refund_id, refund_percent, refunded_after_payout | admin session (so the audit names the admin) | AC-12 codes |
| `private.operations_tick()` | pg_cron every 15 minutes | none | counts moved | database | none |
| Server actions `src/lib/admin/operations-actions.ts`: `addBookingNote`, `updateSettlements`, `cancelBooking` | POST | Zod validated fields | `ok` / `fail(code)` | `requireAdmin()` | the codes above (added to `GUARD_CODES`); unexpected errors to Sentry without personal data or the reason |
| `/admin/audit?booking=<reference>` | GET | reference | entries for the booking, its payments, refunds, settlement | admin | unknown reference: empty list |
| Pages `/admin/bookings`, `/admin/bookings/[reference]`, `/admin/payments`, `/admin/settlements` | GET | AC-1, AC-4, AC-9 filters | AC-1 to AC-13 | admin | admin 404 |

`cancelBooking` after commit: `requestRefund(refundId)`, the cancellation email through the email door, `raiseAlert("refunded_after_payout")` with the reference only, the `cancellation_requested` server event; each failure is logged and alerted and never undoes the cancel.

**Value sourcing**:

| Action | Value | Source |
|---|---|---|
| Search | customer match kind | input shape (AC-1): `@` → email; 7 or more digits → last 9 digits of the phone; else name, escaped |
| Search, detail | "Expired" | AC-2 rule: `now()` in SQL, `holdEndedWithoutPayment` in code |
| Search, settlements | departure date range | `(departs_at at time zone 'Africa/Cairo')::date` between the two dates (no `cairo_instant`, which refuses the missing midnight of the spring clock change) |
| Detail | prices, total, commission, fees, cancellation hours | booking snapshot columns (rule 2) |
| Detail | acting admin on a cancel | the booking's cancel audit entry (actor display name) |
| Detail | author names on notes | `staff_members.display_name` by `created_by` (admins read all staff rows), else "Former staff member" |
| Settlement | gross, commission, amount | `bookings.total_piasters`, `bookings.commission_bps` at creation |
| Settlement | eligible_at | `bookings.departs_at` − 24 hours; the 24 is a database constant mirrored by `platform.settlementEligibleHoursBeforeDeparture` (a pgTAP check and a unit test pin both to 24) |
| Settlement | today in Cairo (paid on check) | `(now() at time zone 'Africa/Cairo')::date`; lower bound the booking's `created_at` Cairo date |
| Settlement | refunded | `payments` trigger on the confirming payment (AC-7) |
| Settlements page | totals | `sum(amount_piasters)` and count over the filtered rows, in SQL |
| Cancel | confirming payment | AC-11 rule |
| Cancel | refund percent | database: initiator, `clock_timestamp()`, `bookings.departs_at`, `bookings.free_cancellation_hours`, `p_full_refund`; page: `refundPercent()` in `src/lib/bookings/cancellation.ts` (same rule, display) passed back as `p_expected_percent` |
| Cancel | refund amount | the confirming payment's `paid_amount_piasters` |
| Cancel email | refund days | `platform.refundDaysEstimate` (new, 14) |
| Job | completion time | `bookings.departs_at` + 24 hours (database constant) |
| Audit filter | ids for one booking | the booking id, its payment, refund, and settlement ids |

**Key invariants**:
- At most one settlement per booking; every booking with a confirming payment that reached `CONFIRMED` has one (backfill + trigger, pgTAP).
- A settlement whose booking was refunded can never be processed, settled, or released (`booking_refunded_at`, set only by the payments trigger).
- Settlement states are only the brief's five (rule 5); `SETTLED` only after `ELIGIBLE`, with a reference and date; nothing moves money (rule 6).
- A cancelled booking's seats never count (rule 1); the cancel, refund record, and settlement change commit together.
- A refund is only ever the whole captured amount, at most one per payment (`refunds_payment_key`); `REFUNDED` comes only from a verified result (rule 8).
- Notes are append only; settlement and booking changes are audited in the same transaction (rule 7).
- Lock order: cancel takes booking → payment → (settlement through the trigger); batch settlement updates and the job lock rows in id order; the settlement guard never locks a booking.

**Security model**: admins only for everything here. Admin writes use the admin's own session so the audit names them: notes and settlements through RLS policies, column grants, and guards; the cancel through a definer function that checks `is_admin()`, which agencies and anonymous callers cannot use. The guard branches that let an admin caller change bookings, payments, and refunds are reachable only from that function, because admins have no table write grant on those tables. Tourist contacts appear only on the admin booking detail page, masked from recording; `customer` is stripped from analytics addresses. No new secret, no new key use.

**Configuration required**: no env vars. `platform.ts` gains `refundDaysEstimate: 14`. The pg_cron job is created by the migration in every database (no Vault entry).

**Critical test scenarios**:
- Happy path: confirm a booking → settlement `NOT_ELIGIBLE`; time passes → `ELIGIBLE`; bulk settle with a reference; audit shows each step with its columns, verifies **AC-5**, **AC-6**, **AC-8**, **AC-9**
- Cancel paths: customer early (100%), exactly at the line (0%), late (0%, settlement unchanged), late with override (100%), agency (100%), already refunded outside the app (no second refund), after payout (flag and alert), outcome changed between page and submit, verifies **AC-11**, **AC-12**, **AC-13**
- Outside refund: a dashboard refund adopted by `apply_refund_result` holds the settlement; a duplicate payment refund does not, verifies **AC-7**
- Concurrency: an admin cancel racing a late `apply_payment_result` or a refund event on the same booking never double refunds or leaves seats counted (two sessions, admin JWT claims set in the dblink session), verifies **AC-12**
- Auth: agency and anonymous get nothing from settlements and notes and cannot cancel, verifies **AC-15**
- Privacy: searched email absent from analytics addresses; contacts masked, verifies **AC-14**

## Build plan

One slice (owner choice), one migration, tests first on the money and state paths.

1. **pgTAP first**: `080_admin_operations.test.sql` (built as `100`, since `080` and `081` were taken by spec 0006) (settlement trigger on every confirm path, the backfill incl. refunded bookings, gross equals paid amount; amounts with a non zero commission; settlement guard transitions, refusals, and column grant; the payments trigger incl. duplicate payment refunds; the job for both moves and its audit actor; notes append only and admin only; the expiry rule; `admin_search_bookings` filters incl. a spring clock change date; `admin_cancel_booking` every branch, refusal, guard branch, and audit actor; RLS and execute rights for agency and anonymous) and `081_admin_cancel_race.test.sql` (cancel against a late payment and against a refund event in two sessions); `005` gains the new `api` function, satisfies **AC-2**, **AC-5** to **AC-8**, **AC-10**, **AC-12**, **AC-15**
2. **Migration** `admin_operations`: tables, policies, grants, guards (settlements, notes, bookings, payments, refunds branches), refund reason, the settlement trigger, the payments trigger, backfill, functions with revokes, pg_cron job, email kind in `api.checkout_mark_email_sent`; `db:reset`, `test:db`, `db lint`, `db:types`, satisfies **AC-5** to **AC-8**, **AC-10**, **AC-12**, **AC-13**, **AC-15**
3. **Logic with unit tests**: `cancellation.ts` (`refundPercent`, confirming payment choice), search parameter parsing and customer match kind, settlement action schemas, status and reason labels; `GUARD_CODES`, `OpsAlertReason`, analytics types, satisfies **AC-1**, **AC-2**, **AC-11**
4. **Data layer**: `src/lib/admin/operations-queries.ts` (search, detail, payments with counts, settlements with totals, notes) and the audit `booking` filter with `settlement` as an audit entity (labels, reference lookup), satisfies **AC-1**, **AC-3**, **AC-4**, **AC-8**, **AC-9**
5. **Server actions** `addBookingNote`, `updateSettlements`, `cancelBooking` (after commit work), unit tests with the Supabase mock; `customer` added to the sensitive parameters, satisfies **AC-10**, **AC-12**, **AC-13**, **AC-14**
6. **Email**: cancellation template (English and Arabic), `notifications.ts` kind, recheck query; tourist booking page refund line, satisfies **AC-13**
7. **Pages**: nav links; `/admin/bookings` and its detail page (cancel panel and dialog, settlement panel, notes, outside refund warning, acting admin); `/admin/payments`; `/admin/settlements` with bulk actions and totals; the departure page's reason display fix; checked in the browser pane at 390 pixels and desktop, satisfies **AC-1**, **AC-3**, **AC-4**, **AC-9**, **AC-11**, **AC-14**
8. **End to end** `e2e/admin-operations.spec.ts` with the `db.ts` eligibility helper, satisfies **AC-16**
9. **Docs**: `architecture.md` "Admin operations (position 11, spec 0009)", `ui-registry.md`, build plan 11 row, decision log, Q14 resolved for admin cancels, spec 0004 and 0007 follow ups ticked, satisfies **AC-6**, **AC-13**

## Consequences

**Positive**:
- Every confirmed booking has a traceable settlement, and the team can pay agencies by hand with a record of each transfer.
- Any refund, also one made in the XPay dashboard, stops the settlement from being paid.
- Admins can cancel and refund in one place; seats return at once and the audit names who did it.
- `COMPLETED` finally gets set, which spec 0007's portal already understands.

**Negative / tradeoffs**:
- One large slice and migration touching the bookings, payments, and refunds guards, the riskiest tables; G2 must review it.
- Admin cancel brings part of position 10 forward (refund policy by initiator), while tourist self service cancel stays deferred.
- `COMPLETED` at departure + 24 hours marks multi day trips completed while they still run; it only changes the label.
- Settlement amounts ignore commission changes after booking (snapshot), and partial refunds do not exist.
- A refund made in the XPay dashboard on a confirmed booking still leaves the booking confirmed (seats sold) until an admin cancels it; the page warns and the settlement is held.
- An admin can cancel after the agency was paid; the money then has to be recovered by hand.

**Neutral**:
- A third pg_cron job, database only, runs in every environment.
- Q17 (cancelling a whole departure with bookings) stays open: admins now cancel its bookings one by one, then the departure.

## Follow-up

- [x] Decision log: owner decisions of 2026-10-14 for this spec; Q14 resolved for admin cancels (refund through the API); Q17 stays open. (Recorded 2026-11-21.)
- [x] Tick spec 0004's position 11 follow up and spec 0007's `COMPLETED` follow up when this ships.
- [ ] G2 review: the guard branches, `admin_cancel_booking`, both triggers, the settlement guard, and the job.
- [ ] Position 10 (deferred) reuses `admin_cancel_booking`'s refund rule for tourist self service cancels.
