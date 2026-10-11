# G1 security review, spec 0004 (positions 04 and 05), 2026-10-11

**Reviewer**: project agent `security-reviewer`, run on Claude Sonnet 5.5 (the code was written on Opus), fresh context, read only.
**Scope**: slice 05 on `pos/05-payment` (uncommitted, against `origin/main` 21dd46b) plus slice 04 as merged in 342644c (it never had its own security review). Spec 0004's G1 checklist: service role checkout path, token derivation, webhook verification, refund paths, rate limits, grants.
**Main thread check**: the confirmed finding was verified in `node_modules` (posthog-js `lazy-recorder.js` and `@sentry/replay` both emit `href: window.location.href` in replay Meta events). The reviewer did not run the test suites.

## Confirmed vulnerabilities

- **Medium**, `src/instrumentation-client.ts:77-85` (with `:33`, `:41`, `:71`). The booking link token (`?token=`) reaches PostHog and Sentry inside session replay data, so anyone with access to either project can collect permanent view only tokens of confirmed bookings. This contradicts AC-28 and AC-33 ("the `token` parameter is removed from URLs sent to PostHog and Sentry") and rule 9.
  - `before_send` scrubs only the named URL properties of an event; replay is on for booking pages (`disable_session_recording: onStaffPage` is the only exception).
  - posthog-js sends the page URL in each snapshot (rrweb Meta event `data.href = window.location.href`, inside `properties.$snapshot_data`), which is never scrubbed.
  - Sentry Replay does the same (`href: window.location.href`), with `replaysOnErrorSampleRate: 1.0` and no `beforeAddRecordingEvent`.
  - Fix (preferred): stop carrying the token in the URL after the first request: the booking route checks `?token=`, sets an httpOnly view only cookie (its own label), and redirects to `/bookings/<ref>`. That also keeps the token out of Vercel's logged URLs and browser history. Alternative: scrub `href` in snapshot Meta events in `before_send`, add `beforeAddRecordingEvent` for Sentry, and `history.replaceState` before the recorders start. Either way, test the scrubbers with a `$snapshot` payload and a Sentry replay Meta event that contain `?token=`.

## Likely issues (needs a test to confirm)

1. **Medium low (rule 1)**: `checkout_start_payment` extends a hold without taking the departure lock (`payments.sql:520-562`). Session A (extension) reads `clock_timestamp()` just before the hold's end H; session B (`checkout_create_hold`, holding the departure lock, started at or after H) counts A's seats as free and grants a hold; A commits its extension; both holds are active and both can confirm without a seat check. A milliseconds window, but the hold's owner knows H. Fix: lock the departure (`for update`) after the booking and before reading the clock; prove it with a dblink test like 051.
2. **Low medium (money)**: the recheck never looks at `FAILED` payments with reason `cancelled` (`recheck.ts:107`). `cancelled` is set only when our side expired the session, like `replaced`; a payment in flight at cancel time plus a lost webhook is never found. Fix: include `cancelled` (or every reason) in the 48 hour lookback.
3. **Low (money)**: a refund row with `requested_at` null (crash before the first request was recorded) skips the refund listing and the 24 hour window (`recheck.ts:180-183`, `:204-227`). Fix: use `created_at` when `requested_at` is null, and always list XPay's refunds first when the payment has a session.
4. **Low medium (rule 5)**: a partial refund made in the XPay dashboard is recorded as a full refund through `refund.created` (`events.ts:233-260`); only `charge.refunded` checks amounts. Fix: carry the refund amount in the refund events and ignore (and alert on) a refund below the captured amount; treat a missing `refunded` or `amountRefunded` on `charge.refunded` as unknown, not full.
5. **Low (CSRF)**: a GET render changes payment state (`checkout/[reference]/page.tsx:84-90`): `?payment=cancelled` with the checkout cookie expires the open XPay session; `SameSite=Lax` sends the cookie on top level cross site navigations. Needs the reference; burns one of 3 attempts. Fix: make the settle a POST or server action, or require `Sec-Fetch-Site: same-origin|none`.
6. **Low (availability)**: per address limits are shared behind CGNAT or hotel Wi-Fi. The failed link check peek runs before the token check, so a valid cookie holder behind an address with 30 failures sees a 404 on their own booking (`booking-page.ts:130-136`); Reserve Now limits behave the same way. Fix: check a valid cookie or token first and apply the limit only to failures, or key it by address plus reference; confirm the Reserve Now limits for hotel groups with the owner.
7. **Info**: `analytics_id` is client supplied and used as the distinct id of server events (`schemas.ts:35-41`, `server-analytics.ts:34`); it can only poison analytics.

## Missing guardrails

- No full Content Security Policy (`next.config.ts:12-21` sends only `frame-ancestors 'none'`; the tracker lists a full CSP as a pre G1 item). Add `script-src`, `connect-src`, `form-action`, `base-uri`, `frame-src` (Turnstile), plus `X-Content-Type-Options: nosniff` and `Permissions-Policy`.
- "Deployment" means only `VERCEL_ENV` is `production` or `preview` (`site.ts:21-23`). On any production build where it is unset and secrets are missing, the public local HMAC secret, Turnstile's always pass test keys, and the outbox would be used instead of failing closed. Treat `NODE_ENV === "production"` or `VERCEL` as a deployment unless an explicit local flag (set by `scripts/e2e.mjs`) says otherwise.
- The link token never expires and cannot be revoked until position 10. Keep Resend click and open tracking off for the sending domain (an owner step), or the token passes through Resend's redirector.
- No payment attempt velocity limit beyond 3 sessions per booking; card testing is bounded only by XPay's own tools.
- No test proves the PostHog, Sentry, or Vercel scrubbers on replay payloads (see the confirmed finding).
- The checkout cookie has no `__Host-` prefix (low value while only `leal.world` exists).
- `http://` is accepted for `payments.checkout_url` and the browser follows `redirectTo` without a host allowlist; not exploitable now (the value comes only from XPay's `^https://` answer or the local fake), but an allowlist (`*.xpay.app`, local hosts) is cheap.

## Checked and sound

- RLS and grants on `bookings`, `booking_travelers`, `rate_limits`, `payments`, `refunds`, `payment_events`: revoke all, admin read only, service role select only, writes only through definer functions (pgTAP 050).
- Every `api.*` function revoked from all API roles, then granted to exactly one; pgTAP 005 allowlist matches; empty `search_path`; `api` holds no tables; `reconcile_tick`, `reopen_hold`, and the guards are uncallable by API roles.
- Guard triggers: direct writes are impossible for every API role; transitions require their proof in the database.
- `apply_payment_result`: matching and in transaction event dedupe; lock order; clock based hold decision with the late seat check under the departure lock (own seats added back); one outcome for every paid result.
- Webhook verification: raw body HMAC, constant time, 300 s tolerance, several `v1`, livemode match; 400, 500, 200 as specified; missing keys fail closed.
- Fake provider fenced off deployments (provider name, webhook route, hosted page route).
- Tokens: 256 bit HMACs with distinct labels, never stored, constant time compare; the link token is view only; actions and the status route check the cookie first.
- No enumeration: unknown reference and wrong token give the same answers everywhere.
- Booking page: no contact columns selected, `noindex`, `Referrer-Policy: no-referrer`; Vercel Analytics and Speed Insights drop query strings.
- Cron route: POST, constant time bearer check, 16 character minimum, fails closed on a deployment; `reconcile_tick` posts only to an `https://` Vault URL.
- Money recomputed on the server and snapshotted; adapters refuse line items that do not sum to the total; table checks on totals and currency.
- Turnstile verified before inventory and limits; test key results refused on deployments; atomic rate limit; advisory lock per address for active holds.
- Redirect sources limited to XPay's `^https://` answer, the stored checkout URL, or internal paths; return and cancel URLs from `appOrigin()`.
- No `dangerouslySetInnerHTML`; emails escape every value; ops emails carry no tourist PII; no committed secrets; lint fences `XPAY_*` and `RESEND_API_KEY`; outbox refused on deployments.
- Sentry request and span URL query strings filtered (SDK `urlQueryParams.deny`, `scrubEvent`, breadcrumbs); server action bodies not attached.
- Admin pages use the admin's own session; audit triggers cover bookings, payments, refunds without PII, in the same transaction.
- Server actions: Next's Origin check plus `SameSite=Lax`; Zod on inputs.

## Resolution (2026-10-12, owner: "Everything code side")

- Confirmed finding: fixed both ways. The email link is `/bookings/<ref>/open?token=`; that route sets an httpOnly view cookie and redirects to the token free page (old `?token=` links pass through it), so the token is never in the address recorded by replay, logs, or history. `scrubRecordingEvent` also strips sensitive params from replay Meta `href` in Sentry (`beforeAddRecordingEvent`) and PostHog (`$snapshot_data` in `before_send`), with tests on both payload shapes.
- Likely 1: `checkout_start_payment` locks the departure before reading `clock_timestamp()`; pgTAP 051 race case BK-PAYR05.
- Likely 2: the recheck includes `cancelled`.
- Likely 3: `requested_at ?? created_at`; XPay's refunds are always listed first.
- Likely 4: refund events carry the amount; partial or unknown amounts are not recorded and alert.
- Likely 5: the cancel URL carries an HMAC `ct` of the payment id; without it the GET only redirects.
- Likely 6: link checks keyed by address and reference; no token, no count. Reserve Now and Pay limits for shared addresses: owner question Q25.
- Likely 7: accepted (UUID only; analytics skew at worst).
- Guardrails: full CSP and hardening headers (`src/lib/security/headers.ts`); `isDeployment()` covers any production build unless `LEAL_LOCAL_RUN=1`; `__Host-` cookies on deployments; XPay session URLs limited to `https://` `xpay.app` and subdomains; Pay limited to 6 per address in 10 minutes. Owner steps: Resend click and open tracking off (S6); confirm the hosted page host in test mode (S1). Token expiry and revocation stay with position 10.
- Checks after the fixes: typecheck, lint, lint:rtl, format clean; unit 518/518; pgTAP 584/584; e2e 17/17 on a fresh build.
