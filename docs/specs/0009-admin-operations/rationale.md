# 0009 rationale: admin operations

Build spec: [index.md](index.md).

## Context

Brief §24 asks for booking search (reference, customer, agency, trip, date, status), a payments view by status, and settlement with a manual "mark settled"; §18 defines settlement as its own record with five states, eligible 24 hours before departure, and no automatic transfer; §39 asks for a simple internal note per booking. Rules 5, 6, and 7 make settlement a separate audited record that never moves money.

What exists: admins see bookings only per departure (spec 0004 AC-19 and AC-36). No settlement table. Nothing sets `COMPLETED`. Expired holds are derived, so any list must apply the expiry rule (spec 0004 follow-up). Position 10 (tourist cancel and refund) is deferred, with the plan that admins refund in the XPay dashboard; the recheck then adopts that refund and marks the payment refunded, but the booking stays `CONFIRMED` and keeps its seats, so the inventory is wrong after every manual refund. Booking, payment, and refund writes go only through `api` functions; the booking guard allows only the system's own transitions today.

Forces: money correctness (rules 1, 5, 6, 8), the audit naming the real admin (rule 7), tourist data on admin pages only (rule 3), a launch on 2026-10-21, and G2 reviewing this position.

## Options considered

### Option 1: per booking settlement by trigger, database job, admin writes with the admin session (chosen)

A trigger creates the settlement when a booking confirms; a pg_cron job flips time based states; admins update settlements and add notes through RLS and guards; the cancel is one definer function admins call themselves.

**Pros**: every confirm path is covered without touching each function; states stored as the brief names them; the audit names the admin; the cancel commits seats, refund record, and settlement together.
**Cons**: another job and a larger bookings guard; a definer function callable by `authenticated` needs its own `is_admin()` check.

### Option 2: settlement derived at read time

No table; settlement status computed from booking and clock, with a small table only for settled payouts.

**Pros**: nothing to keep in sync; no job.
**Cons**: brief §18 and rule 5 ask for a separate record with its own state; "held" and "processing" need storage anyway; harder to audit.

### Option 3: cancel through the service role in a server action

The action checks the admin, then calls a service role function like the checkout paths.

**Pros**: same door as the checkout functions.
**Cons**: the audit would record `system`, not the admin (rule 7), and the secret key would widen to an admin feature.

## Rationale

The trigger plus job keeps the stored states equal to the brief's and catches confirmations from the webhook, the recheck, and late payments without editing those functions. Calling the cancel with the admin's own session is the only way the existing audit trigger records who cancelled. Doing seats, refund record, and settlement in one transaction, with the provider call after commit, follows the pattern spec 0004 already proved for system refunds, so a provider outage never leaves seats sold or a refund unrecorded.

## Owner answers (2026-10-14, asked in chat)

Admin cancel with a refund through the API (brief §19 policy, override to full for a late customer cancel); one settlement per confirmed booking; eligibility by a 15 minute pg_cron job; append only notes; a refunded booking's settlement goes to `HELD` ("Booking refunded"); a refund after payout is allowed, flagged, and alerted; `COMPLETED` by the same job 24 hours after departure; **one slice** (the recommendation was two); customer search by email, phone digits, or name; departure date range; expired holds hidden by default; payments page with status tabs; settlement moves Eligible → Processing → Settled, Held with a reason, release by the clock; payout reference and paid on date; cancellation email with the refund line; totals per agency on the settlements page; cancellable while `CONFIRMED` until departure + 24 hours; a failed refund call keeps the cancel and retries.

## Calls made without asking

- **`booking_refunded_at`** on settlements instead of a separate "refunded after payout" flag: one timestamp serves both the held reason and the after payout warning.
- **Bulk settlement only within one agency, at most 100 rows**, so one transfer reference never spans agencies.
- **Search as one invoker SQL function** (RLS still applies), because the name match needs the travelers join and the expiry rule needs the payments join.
- **`cancellation_requested` server event** for admin cancels, carrying initiator and refund percent; position 12 audits it.
- **Refund days estimate (14) in config** for the email line, since XPay's real timing is still Q24.
- **A payment refunded outside the app** gets no second refund on cancel; the settlement is treated as refunded.
- **Backfill scope** (2026-11-21, while building): only bookings that reached CONFIRMED get a settlement. AC-5 also names "admin cancelled" bookings with a confirming payment; the system cancels before confirming (seats gone, amount mismatch) never owed an agency, so they get none, matching the key invariant. For the owner to confirm.
- **References**: none.

## Cross check (2026-10-14, Sonnet, read only)

Confirmed: a cancel racing a late webhook serializes on the booking lock; a dashboard refund adoption racing a cancel links to the cancel's pending refund (no double refund); `refunds_payment_key` allows one refund per payment; pg_cron already runs in every environment. Found 15 completeness gaps and 5 soundness points; the owner chose "apply all recommended fixes". Applied: admin branches in the payments and refunds guards (the spec had extended only the bookings guard, so the cancel could not run), `confirmed_at` kept and the email mark set once; the admin departure page's reason lookup fixed (it would break on free text); the confirming payment defined so a duplicate payment refund is not read as an outside refund; **a payments trigger that holds the settlement on any refund of the confirming payment**, replacing settlement code in the cancel and covering dashboard refunds and the backfill; process, settle, and release refused once refunded, with `booking_refunded_at` outside the admin column grant; Cairo date comparison instead of `cairo_instant` midnight (the spring clock change has no midnight); audit columns, entity, labels, and a booking filter; the email kind, key, notifications wiring, recheck query, and an "already refunded" line; `p_expected_percent` with `outcome_changed` and the exact 24 hour boundary; phone match on the last 9 digits and escaped name search; explicit hold status versus Expired filters; an e2e eligibility helper; batch and job locks in id order, no departure lock in the cancel; `not_found` for unknown ids; release clears `processing_at`; tourist booking page refund line; execute revokes for the new `public` functions; a fallback note author; the acting admin on the detail page; admin claims in the race test; gross equals the paid amount.

## Evidence: existing state read for this design (2026-10-14)

- `supabase/migrations/20261010140524_payments.sql`: payment and refund state sets; `apply_refund_result` adopts dashboard refunds without touching the booking status; refund reasons are a fixed list.
- `supabase/migrations/20261009091650_checkout_holds.sql`: `cancelled_by` allows customer, agency, admin, system; `cancellation_reason` 1 to 500; the booking guard refuses other status changes.
- `src/lib/bookings/status.ts`: `isOpenPayment`, `holdEndedWithoutPayment` (the expiry rule).
- `src/lib/bookings/payment-flow.ts`: `requestRefund` after commit with alerts.
- `src/config/platform.ts`: `commissionBps`, `settlementEligibleHoursBeforeDeparture`.
- Spec 0004 follow-up: position 11 owes settlement backfill, manual refunds, `COMPLETED`, and search with the expiry rule.
