# Promo codes on custom trips: what slice C must do

From the promo codes work (spec 0032, `docs/specs/0032-promo-codes.md`, PR 88), handed over by the owner on
2026-12-30. **Owner decision: promo codes apply to custom trips too.** Read this before writing slice C, and
check it against `main` then: it describes promo codes as they were on that day.

## Rules

- A code takes its percent off the group price, or off the total per person. Leal pays the discount, and the
  agency is owed the full price.
- One use per customer counts across normal and custom trips.
- A code limited to chosen trips does not work on a custom trip (`promo_not_for_trip`), because a private trip
  has a new id. Codes for everything, or for the offer's agency, work.

## Order

1. Promo codes merge first. Slices A and B may merge before or after.
2. Rebase on `main` with promo codes in it **before** writing slice C. Build every function below from promo's
   version. An older copy silently drops the promo rules.
3. Every custom trips migration has a later timestamp than promo's `20261230100000`.
4. `claude/activities-db` (spec 0030) changes `checkout_create_hold`, a sibling of `custom_offer_checkout`. The one
   that merges second keeps the other's changes, and that branch renames its migration after the newest one.

## What promo codes add

- **Tables**: `promo_codes`, `promo_code_targets` (admin only, audited, never deleted).
- **Columns on `bookings`**: `promo_code_id`, `promo_code`, `promo_percent`, `discount_piasters` (default 0),
  `promo_customer_key` (sha256 of the folded lead email, set at Pay).
- **Checks on `bookings`**: `bookings_total_matches` (adults and children at their prices, minus the discount),
  `bookings_promo_snapshot` (no code: all empty and discount 0; a code: all set, 1 to 90 percent, a discount above 0
  in whole pounds), `bookings_promo_customer_key`.
- **Functions**: `private.booking_subtotal(bookings)`, `private.promo_discount(subtotal, percent, cap)` (down to a whole
  pound, then capped), `private.promo_refusal(code, trip, agency, at)`, `private.promo_used_by(code, key, booking)`,
  `private.promo_has_paid_booking(key, booking)`, `api.checkout_apply_promo`, `api.checkout_remove_promo` (service role;
  they set `leal.promo_change` to the booking id while they write), `api.admin_promo_code_usage()`.
- **A use** is a confirmed, completed, or customer cancelled booking, a live hold, or a payment opened in the last 35
  minutes. Agency and admin cancellations, expired holds, and bookings refunded without being confirmed give it back.
- **Replaced functions**: `private.guard_bookings`, `api.checkout_start_payment`, `private.guard_settlements`.
- **Lock order**: booking, payment, promo code, departure.
- **Codes**: `promo_invalid`, `promo_not_started`, `promo_ended`, `promo_not_for_trip`, `promo_not_eligible`,
  `promo_changed`, `promo_too_small`, and for admins `promo_code_taken`, `promo_code_locked`.

## Database

| Part | What to do |
|---|---|
| `bookings_total_matches` | With a group price the adult and child prices are null, the sum is null, and a null check passes, so any total would be accepted. Replace it with `total_piasters = coalesce(group_price_piasters, adults * adult_price_piasters + children * child_price_piasters) - discount_piasters`, and add `(group_price_piasters is null) = (adult_price_piasters is not null)` |
| `private.booking_subtotal` | Return `coalesce(group_price_piasters, adults * adult_price_piasters + children * child_price_piasters)`, still immutable with an empty `search_path`. Apply, remove, and Pay then work for group prices |
| `private.guard_bookings` | Start from promo's version. Add the group branch beside the price snapshot check (private trips do not call `date_prices`). `group_price_piasters` never changes after insert. The total and promo columns still change only on a `CHECKOUT_HOLD` under `leal.promo_change` |
| `api.checkout_start_payment` | Start from promo's version. Add the refusals of a private trip (date cancelled, request not `OPEN`). Order: booking, payment, promo code, departure, then the request |
| `private.guard_settlements` | Leave it: gross is total plus discount, which is the full group price |
| `api.apply_payment_result` | Promo does not change it. Add the request lock and the `OPEN` check. A late payment that is refunded is never confirmed, so the code's use comes back after the 35 minutes |
| `custom_offer_checkout` | A normal hold, which starts with no code. A changed offer gets a new hold, so the code is entered again. "Book again" reopens the same hold and keeps it. `other_checkout_open` cancels the other hold and its code |
| One use per customer | `checkout_save_details` fixes the email to the account's own. Two tabs paying two offers with one code: the second Pay answers `promo_not_eligible` while the first payment is open |

## App

- `src/lib/promo/discount.ts` `bookingSubtotal()`: use `groupPricePiasters` when set.
- `src/lib/bookings/queries.ts` `CheckoutBooking`: add `groupPricePiasters`, and `group_price_piasters` to `COLUMNS`.
- `src/lib/bookings/actions.ts` `lineItems()`: add the group case and a group with promo line (such as `linePromoGroup`) at the
  total. Keep the reload after `checkout_start_payment`.
- `src/components/checkout/order-summary.tsx`: "Group of N" instead of the lines per person; keep the promo rows and field.
  Links to `/trips/<slug>` go to Custom trips.
- Booking page, emails (confirmation and operations), admin booking page, and `src/lib/admin/operations-queries.ts`: group rows
  beside the promo rows.
- Merge by hand, keeping both sides: `messages/*.json`, `src/config/platform.ts`, `src/lib/db/errors.ts`, `005_api_functions.test.sql` (in its order),
  `scripts/g3/2-wipe.sql`, `scripts/showcase/run.mjs`, `AGENTS.md`, `context/architecture.md`. Regenerate `database.types.ts`.

## Tests

- **Database**: group booking with a code (discount down to a pound and capped, Pay asks for the discounted total, the settlement gross
  and commission use the group price, a refund returns what was paid); the total check refuses a wrong group total and a booking with no price at all;
  one email uses a code on a normal trip and then a custom trip (refused, allowed after an agency or admin cancellation, still used after a customer
  cancellation); code scopes for trips and agencies; a percent edited after it was applied answers `promo_changed`; an offer edited after a payment with a code
  is refunded and the use comes back after 35 minutes.
- **Unit**: `bookingSubtotal` with a group price, `lineItems` for a group with and without a code, the order summary rows.
- **End to end**: a custom trip checkout with a code at 390 pixels, English and Arabic.
