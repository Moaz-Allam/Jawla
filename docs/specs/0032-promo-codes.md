# 0032. Promo codes

**Date**: 2026-12-30
**Status**: In Progress (owner, 2026-12-30: "promo code which is admin adds promo codes and label them
with a specific name and code, the code itself, and the number of people applied it so far, also what
is the percentage of this code promo and should also apply all the terms related to promo codes";
research and this spec first, then the owner's workflow. Decisions on a call the same day: Leal pays
the discount, no limit on total uses, no minimum spend, one code per booking, one use per customer,
the first code runs Dec 30 to Jan 31, and the assistant's other defaults.)
**Branch**: `claude/promo-codes`
**Amends**: [spec 0004](0004-departures-holds-payment/index.md) (the hold's total, the payment
request), [spec 0009](0009-admin-operations/index.md) (the settlement's gross)
**Brief §40**: "Advanced promotions" is listed as out of scope; the owner asked for this feature on
2026-12-30, which is the go-ahead brief §40 asks for.

The research, the reasoning and the owner's decisions are in the Claude Doc "Leal promo codes:
research, spec and architecture" (2026-12-30). This file is the spec the code follows.

## Summary

Admins create promo codes on Admin → Promo codes: a label for the team, the code, a whole percent off
(1 to 90), the first and an optional last day (Egypt time), an optional largest discount in EGP, an
optional "first booking only", and where it works (all trips, chosen agencies, or chosen trips). A
tourist opens "Have a promo code?" on the checkout page and applies one code to the hold; the database
computes the discount and keeps it on the booking (rule 2). XPay is charged the discounted total.
Leal pays the discount: the agency's settlement is the full price.

## Owner decisions (2026-12-30)

| # | Question | Decision |
| --- | --- | --- |
| 1 | Who pays the discount | Leal; the agency's settlement gross is the full price |
| 2 | Largest percent | 1 to 90% (XPay cannot take a zero payment) |
| 3 | One customer | The lead email, Gmail dots and "+tags" folded; one use per customer |
| 4 | Cancelled booking | The use comes back when the agency or Leal cancels, not when the tourist cancels |
| 5 | Where a code works | All trips by default, or chosen agencies or trips |
| 6 | Fixed amounts | Not now; percent only |
| 7 | Agencies | The portal shows the full price and no code |
| 8 | Terms page | Drafted in English and Arabic for the owner's approval before it goes in |
| 9 | Total use limit | None |
| 10 | Minimum spend | None |
| 11 | Codes per booking | One |
| 12 | First code | Dec 30, 2026 to Jan 31, 2027 (the owner creates it on Admin → Promo codes) |

## Acceptance criteria

- **AC-1 (codes)**: admins create, edit, pause, activate and archive codes; nobody else reads or
  writes them (RLS). A code is 4 to 20 of A to Z, 0 to 9 and inner hyphens, stored in capitals, unique
  forever (`promo_code_taken`). Once a booking paid with a code, its code and percent are locked
  (`promo_code_locked`); label, dates, cap, scope and status stay editable. Codes are never deleted.
  The list shows each code's percent, status, dates, "used so far" (CONFIRMED and COMPLETED bookings)
  and live holds, and the discount given; a code's page lists every booking that paid with it.
- **AC-2 (apply)**: `api.checkout_apply_promo` takes a live hold with no open payment and the code
  text only; discount = subtotal × percent, rounded down to a whole pound, then capped. A second code
  replaces the first. `api.checkout_remove_promo` takes it off before payment.
- **AC-3 (refusals)**: `promo_not_started`, `promo_ended`, `promo_not_for_trip`, `promo_already_used`,
  `promo_first_booking_only`, `promo_too_small` (a discount under one pound); an unknown and a paused
  code both answer `promo_invalid`. Each has a plain message in English and Arabic.
- **AC-4 (one use per customer)**: Pay (`checkout_start_payment`) checks the code again, then the
  customer key under an advisory lock on code + key, so two tabs with one email cannot both pay with
  it. Another booking counts as a use when it is CONFIRMED, COMPLETED, CUSTOMER_CANCELLED, or a live
  hold that reached Pay.
- **AC-5 (uses move)**: an expired hold never counts; an agency's or Leal's cancel gives the use back;
  a tourist's own cancel keeps it spent.
- **AC-6 (payment)**: XPay is asked for the discounted total, in one line item for the whole booking
  (no negative lines); refunds return the captured (discounted) amount, as today.
- **AC-7 (agency payout)**: the settlement's gross is total + discount (the full price); commission is
  taken from the gross.
- **AC-8 (checkout page)**: "Have a promo code?" opens one field and Apply; an applied code shows with
  Remove; the summary shows the price, "Promo CODE (N% off)" with the code's end date, and "Pay now".
  Phone and desktop, English and Arabic.
- **AC-9 (emails and pages)**: the confirmation email and the booking page show the code and the EGP
  it took off; the ops email names it; Admin → Bookings shows it with a link to the code.
- **AC-10 (abuse)**: 10 code checks per address in 10 minutes (`platform.promoRateLimit.address`) and
  5 unknown codes per booking (`wrongPerBooking`).
- **AC-11 (audit)**: `promo_code.created` / `.updated` / `.paused` / `.active` / `.archived`,
  `promo_code_target.created` / `.deleted`, and `booking_promo.updated` when a code is applied or
  removed (rule 7).
- **AC-12 (no fake discounts)**: trip cards, trip pages and Compare show the normal price, never a
  crossed out one (rule 2; Law 181 of 2018 Art. 9 bans false discount claims).

## How it is built

- **Migration `promo_codes`**: tables `promo_codes` and `promo_code_targets`; bookings gain
  `promo_code_id`, `promo_code`, `promo_percent`, `discount_piasters` (default 0) and
  `promo_customer_key` (a SHA-256 of the folded email, set at Pay). `bookings_total_matches` becomes
  total = adults × adult + children × child − discount. `guard_bookings` lets the promo columns and the
  total change only on a CHECKOUT_HOLD inside the three functions that set `leal.promo_change` to the
  booking's id; a hold starts with no code. `guard_settlements` takes gross = total + discount.
- **Lock order**: booking → payment → promo code → departure.
- **Never stored**: uses are counted from bookings (`public.admin_promo_code_usage`), like seats.
- **App**: `src/lib/promo/` (code text, the display copy of the discount, Cairo days, the admin form,
  queries and actions), `src/lib/bookings/promo-actions.ts` (apply and remove behind the checkout
  cookie), `src/components/checkout/promo-code-field.tsx`, Admin → Promo codes
  (`/admin/promo-codes`, `/admin/promo-codes/[id]`).
- **Tests**: pgTAP `197_promo_codes` (54 checks), unit tests for the code text, discount, Cairo days,
  form schema, the promo actions and the one payment line; e2e `promo-codes.spec.ts`.

## What this gives up

- Agencies can read a booking's promo columns through the API (their RLS reads their bookings); the
  portal shows none of them. The code is Leal's marketing data, not a secret.
- A late payment (the hold had ended) keeps the discounted price even if the same email paid with the
  code meanwhile; ops gets the usual late payment alert.
- "First booking only" compares folded emails of every confirmed booking without an index; fine at
  pilot scale.

## Out of scope

Fixed amount codes, automatic discounts without a code, more than one code per booking, codes made by
agencies, gift cards, referral codes, batches of single use codes, and a total use limit.
