# 0015. XPay test mode end to end

**Date**: 2026-12-05
**Status**: Accepted (merged 2026-12-05, PR #31)

**AC-7 passed 2026-12-05** on `leal.world` against the owner's new XPay test account (`xpay:check` all
passed). Booking `BK-SQAEQ4` was paid: the signed `/api/webhooks/xpay` call was answered 200 and the
booking was confirmed, and the confirmation email arrived. The decline returned to checkout and a
retry was possible. The admin cancel with refund produced two signed refund webhooks, both answered
200, and XPay shows the payment as Refunded. The 10 minute recheck answered 200 on production.

## Summary

The XPay payment flow was built at position 05 (spec 0004 slice 05) but has never run end to end
against XPay. Getting it working in test mode is a launch condition. The owner now has XPay test keys
(owner, 2026-12-05). On 2026-12-05 the whole XPay documentation (`llms-full.txt`, 13,071 lines) and the
OpenAPI file were read again and compared with the adapter field by field. The adapter matches:

- **Session create:** `afterCompletion` redirect with `{CHECKOUT_SESSION_ID}`, `priceData` line items
  in minor units, `paymentMethodTypes` card and valu, `expiresAfterMinutes` 30 (XPay's minimum),
  `locale` en/ar, `customerDetails.email`, `cancelUrl`, `metadata`.
- **Session object:** `status`, `paymentStatus`, `amountTotal`, `currency`, `paymentIntentId`, and
  `paymentIntent.{amountReceived, currency, latestCharge}`.
- **Refunds:** `POST /refunds` with `paymentIntentId` and `amount`; `GET /refunds?chargeId=` returns a
  bare array; refund status values are upper case.
- **Webhooks:** the `XPay-Signature` header `t=,v1=`, HMAC-SHA256 over `<t>.<raw body>`, 300 seconds of
  tolerance; the envelope fields `id`, `type`, `livemode`, `data.object`.
- **Idempotency:** `Idempotency-Key` on creates; a 409 means the same key is still in progress.
- **Expire:** 200 when expired, 409 when the session is not open.

So this position changes no money logic. It fixes the one place where we break XPay's integration
rules, honours XPay's `Retry-After`, and adds an owner check of the XPay account.

## What XPay's docs say that we do not follow yet

1. **"Don't poll"** (Integration rules; Checking a session's status): XPay says not to re-read
   sessions on a timer, and that it contacts merchants whose integration does. Our 10 minute recheck
   (spec 0004 AC-30) asks XPay about every payment we failed ourselves on every run for 48 hours (up
   to 288 lookups per payment). It also asks about a payment still PENDING after 35 minutes on every
   run until it settles.
2. **409 `Retry-After`:** XPay asks the caller to wait the number of seconds in `Retry-After`. We
   always wait 3 seconds.
3. **`cancelUrl`** is where XPay sends the tourist when a payment **fails** on its page (card
   declined, 3D Secure rejected, ValU timed out), not only when they back out. Already handled
   (spec 0004 AC-25): we settle the payment, and the checkout page says "Payment was not completed.
   Your card was not charged." with the tries left. Seen working in the owner's decline test,
   2026-12-05.
4. **`paymentMethodTypes`:** every type we send must be enabled on the account, or XPay refuses
   every session. Nothing checks this before the first tourist tries to pay.

## Decisions

- **Bounded lookups (no polling).** The recheck asks XPay about a payment only when a lookup can
  tell it something new. The `payments.last_checked_at` column already exists (spec 0004), so there
  is no migration:
  - A payment **FAILED by us** (`provider_error`, `replaced`, `cancelled`) gets at most two lookups:
    the first recheck run after it failed, and one more 24 hours after it failed. A late lost
    webhook is caught by the first lookup; the second is a last look before the 48 hour window ends.
  - A payment still **PENDING** 35 minutes after creation gets one lookup once its session has ended.
    If that does not settle it, it gets one more lookup every 6 hours.
  - The lookups that the return page and the cancel return trigger stay as they are: they happen
    once, when the tourist arrives (XPay's docs recommend exactly this).
  - Refund lookups stay as they are. They are rare (an admin cancels with a refund) and they read a
    refund, not a session.
- **`Retry-After`** is honoured up to the existing 3 second cap. A missing or unreadable header keeps
  the 3 seconds.
- **Owner check script** `npm run xpay:check -- --env <env file>`. It reads `XPAY_SECRET_KEY`,
  `XPAY_WEBHOOK_SECRET`, and `XPAY_API_BASE` from the given file, calls `GET /account` and
  `GET /webhook-endpoints` (both read only), and reports:
  - the key's type and mode;
  - whether EGP can be charged with card and ValU;
  - whether an enabled endpoint in the same mode points at `<origin>/api/webhooks/xpay` and is
    subscribed to the seven events we act on;
  - whether the webhook secret is set in the `whsec_` format.

  It never prints a key or a secret. It exits non zero when a check fails. The origin defaults to
  `https://leal.world` (`--origin` overrides it). It is plain Node, a documented exception to the rule
  4 lint rules like `admin:create`, and it reads the keys only from the file the owner passes.
- **The publishable key is not used.** Hosted checkout needs only the secret key on the server. The
  publishable key (`pk_test_`) is for XPay's browser SDK (Drop-in, Elements), which we do not use.

## Acceptance criteria

- **AC-1** A payment FAILED by us is looked up at most twice by the recheck: on the first run after
  it failed, and once 24 or more hours after it failed. Runs in between do not call XPay for it.
- **AC-2** A PENDING payment older than 35 minutes is looked up when it was never checked after its
  session ended. After that it is looked up at most once every 6 hours.
- **AC-3** Every recheck lookup stamps `payments.last_checked_at` (through `checkout_claim_lookup`).
- **AC-4** A 409 with `Retry-After: 1` waits 1 second before the one retry. A header above 3 seconds,
  or a missing or unreadable one, waits 3 seconds.
- **AC-6** `xpay:check` reports each check as passed or failed. It exits 1 when one fails and never
  prints a value of `XPAY_SECRET_KEY` or `XPAY_WEBHOOK_SECRET`. Unit tests cover the checks with
  stubbed responses.
- **AC-7 (owner, then Claude reads the results)** One full test mode run on `leal.world`:
  1. A booking is paid with test card `5123 4500 0000 0008`, expiry `01/39`, CVV `100`, and 3D Secure
     "Success". The booking shows CONFIRMED and the confirmation email arrives.
  2. A second booking is paid with expiry `05/39` (declined). The tourist returns to checkout, sees
     "Payment was not completed", and can pay again while the hold lasts.
  3. An admin cancels the first booking with a refund. The refund reaches REFUNDED from XPay's
     refund events.
  4. XPay's Workbench shows every webhook delivery answered 200.

## Owner steps (no secret is ever pasted into the chat)

1. In the XPay dashboard (test mode), go to **Developer → Webhooks** and add the endpoint
   `https://leal.world/api/webhooks/xpay`. Subscribe it to these events:
   - `checkout.session.completed`, `checkout.session.expired`,
     `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`
   - `charge.refunded`, `refund.created`, `refund.failed`

   Copy its `whsec_` signing secret. If an endpoint already exists from October (S1), reuse it and
   make sure all seven events are on.
2. In **Settings → Payment methods**, make sure Card and ValU are enabled.
3. In Vercel (project `jawla`, Production and Preview), set:
   - `PAYMENT_PROVIDER` = `xpay`
   - `XPAY_SECRET_KEY` = the `sk_test_` key
   - `XPAY_WEBHOOK_SECRET` = the `whsec_` secret

   Leave `XPAY_API_BASE` unset. Redeploy production.
4. Put the same three values in a local env file of your own, for example `.env.xpay.local` (env
   files are never read by Claude). Then run `npm run xpay:check -- --env .env.xpay.local` and paste
   its output, which contains no secrets.
5. Run the AC-7 test payments, or ask Claude to drive them in the browser.

## Out of scope

- Fawry (pay later at a kiosk): still refused (owner decision 2026-10-09).
- Apple Pay, Drop-in, Elements, saved customers, invoices, payment links.
- Live mode: gate G3 swaps in the `sk_live_` key, adds a live webhook endpoint and its secret, and
  completes XPay KYC.
