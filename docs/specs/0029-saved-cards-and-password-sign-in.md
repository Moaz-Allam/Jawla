# 0029. Saved cards and an optional password for tourists

**Date**: 2026-12-23
**Status**: In Progress (owner, voice call 2026-12-23: "save the payment method for later transactions
for accounts" and "adding a password rather than logging in every time using an email code", "both in
one spec")
**Branch**: `claude/saved-cards-and-password`
**Amends**: [spec 0004](0004-departures-holds-payment/index.md) (payment request),
[spec 0012](0012-tourist-accounts.md) (which sessions are a tourist's),
[spec 0016](0016-account-menu-settings-currency-window.md) (Settings), [spec 0021](0021-sign-in-email-code-only.md)
(a second way in)

## Summary

**Part A, saved cards.** A signed in tourist can tick "Save this card for next time" at checkout. XPay
keeps the card and offers it on its own payment page next time; Leal keeps only its type, last 4 digits,
and expiry, listed in Settings with Remove. The tourist is always present and always presses Pay on
XPay's page: Leal never charges a card by itself.

**It ships switched off.** XPay's public docs do not describe saving a card in enough detail to trust it
with live payments, and the owner chose to build it the usual way and prove it in test mode first. With
`SAVED_CARDS` empty, the payment request is exactly the one that runs today and no page mentions cards.

**Part B, password.** A tourist can add a password in Settings and sign in with it. The emailed code
stays the main way in, and the only way back: there is no "forgot password" email.

## What XPay documents, and what is assumed

Read 2026-12-22 in XPay's public docs (developer reference, `llms.txt`, OpenAPI).

| Piece | Documented | Used here |
| --- | --- | --- |
| `externalCustomerId` on a checkout session (our own id, up to 255 characters) | Yes | Yes |
| `paymentIntent.paymentMethod` on a paid session (type, brand, last 4, expiry) | Yes | Yes |
| "Use Customers to save payment methods for reuse" (Customers page) | One sentence, no fields | The reason to expect it works |
| `paymentIntentData.setupFutureUsage: "on_session"` | **No.** Stripe's name, and XPay's API follows Stripe's shape | **Assumed** |
| `POST /payment-methods/{id}/detach` | **No** | **Assumed** |
| XPay offering a kept card on its hosted page | **No** | **Assumed** |
| Session `mode: "setup"` | Listed, unexplained | Only tried by the check script |

`npm run xpay:saved-cards` (AC-A8) answers each assumption against XPay test mode. Until it does,
nothing here is claimed to work with XPay.

## Acceptance criteria

### Part A: saved cards

- **AC-A1 (switch)**: `SAVED_CARDS` empty or any unknown value: off. `on`: the fake provider or an
  `sk_test_` key only. A live key needs `live`, set on purpose. Off means no box, no Settings section,
  and a payment request with no customer fields. Cards already kept stay stored but unused.
- **AC-A2 (choice)**: only a signed in tourist sees the box, and it starts empty. The server checks the
  session again; a guest who sends the field is a guest.
- **AC-A3 (request)**: a ticked box, or a card kept earlier, names the tourist to XPay by a reference
  made with an HMAC of the account id (never the id or the email). If XPay refuses the request itself
  (400 or 422), the payment goes on as a plain one under its own idempotency key. After a timeout, a
  409, or a 5xx a session may already exist, so a second one is **never** started.
- **AC-A4 (keeping)**: the card is kept only after the payment is PAID, only when that payment asked for
  it, at most 5 per account. Keeping it can fail without touching the booking, the payment, or the emails.
- **AC-A5 (Settings)**: "Saved cards" lists type, last 4, and expiry. The number, the security code, and
  XPay's id never reach the browser or the logs.
- **AC-A6 (remove)**: Remove asks first, then tells XPay, and only then deletes our row. If XPay does not
  confirm, the card stays listed and the page says so.
- **AC-A7 (account deletion)**: asks XPay to forget the cards too; our rows go with the account. This runs even
  while saved cards are switched off.
- **AC-A8 (proof)**: `npm run xpay:saved-cards -- --env <file>` runs the real flow in test mode and says
  which assumption held. It refuses a live key and writes no secret.

### Part B: password

- **AC-B1 (sign in)**: "Use a password instead" on `/sign-in` opens an email and password form, checked on
  the server behind Turnstile (its own action).
- **AC-B2 (guessing)**: a wrong password, an unknown email, an account without a password, and a staff
  email all get the same answer after the same time (1 second). 5 wrong tries for an email from one
  address, or 20 from anywhere, lock password sign in for that email for the rest of a 15 minute window; 30 tries per
  address. The emailed code is never locked by it. A staff email never reaches Supabase Auth here.
- **AC-B3 (who may change it)**: adding, changing, or removing needs an emailed code typed within the
  last 15 minutes, read from the signed session and decided on the server at each save.
- **AC-B4 (rules)**: at least 12 characters, at most 72 bytes, not only spaces, not the account's email.
- **AC-B5 (database)**: a session signed in with a password counts as a tourist's only while the account
  carries `password_set`, which only the server can write. A password set any other way opens nothing.
- **AC-B6 (record)**: audit entries `tourist.password_added`, `_changed`, `_removed`, without the
  password or the email. Saving ends every other session (an open page there keeps
  reading for up to an hour, as with "Sign out everywhere"); this browser stays signed in.
- **AC-B7 (remove)**: every session ends, the old password stops working, the code still signs in.

Both parts: English and Arabic, at 390px without sideways page scroll.

## Decisions

- **No "forgot password" email.** The code already proves the email, so a second reset path would only
  add something to attack. A tourist who forgot signs in with a code and sets a new one.
- **The server sets the password**, not the browser: Supabase lets a signed in session set one without
  the current password, so a copied session could otherwise add its own. AC-B5 makes that useless for an account without a
  password; for one with a password, the cloud project's "Require current password" setting (on since
  2026-12-06, spec 0012 M1) refuses it. That setting has to stay on.
- **Card details stay with XPay**, so Leal's card handling does not change (still XPay's hosted page).
- The privacy page names the password now. Saved cards get their sentence when they are switched on:
  "If you choose to save a card, XPay keeps it. We keep its type, last 4 digits, and expiry date until you
  remove it or delete your account."

## Switching saved cards on

1. On the owner's computer, with a **test** key in a local env file: `npm run xpay:saved-cards -- --env
   <file>`, pay on the page it opens with an XPay test card, then the same with `--resume`, then `--forget`.
2. All assumptions hold: try the site in test mode with `SAVED_CARDS=on`. One fails: fix the adapter or ask
   XPay, and leave it off.
3. Add the privacy sentence, set `SAVED_CARDS=live` on both hosts, and make one real payment with a refund.

## Accepted limits

- Saving the same card twice can list it twice, if XPay gives it a new id.
- A card removed on XPay's side stays in our list until it is removed here.
- With the box ticked and XPay refusing the field, the payment works and the card is not saved; the
  tourist sees no message, only no card in Settings.
- Anyone who knows an email can lock its password sign in for up to 15 minutes at a time. The code still works.
- Out of scope: adding a card without paying, charging a card without the tourist present, choosing a
  default card, a password at sign up.

## Tests

pgTAP `191_tourist_password`, `192_saved_cards`, `005_api_functions`; unit `src/lib/tourists/*.test.ts`,
`src/lib/payments/*.test.ts`, `src/lib/bookings/actions.test.ts`, `scripts/xpay-saved-cards.test.ts`; e2e
`e2e/saved-cards-and-password.spec.ts`.
