# 0004 rationale: departures, checkout holds, and XPay payment

*Decision record for [index.md](index.md). `/develop` builds from index.md and skips this file.*

## Context

> ⚠️ Premise note: this spec covers three build positions (03 departures, 04 checkout hold, 05 payment) in one document, which normally argues for three specs. The owner chose one combined spec on 2026-10-09 so the money path is designed whole before any of it is built, with tests first on holds, inventory, pricing, and webhooks and one fresh security review at G1. The spec keeps them as three slices with their own migrations and PRs, so each can still be built, tested, and merged alone. A second premise risk sits outside the code: going live depends on XPay accepting an Individual account that collects money belonging to agencies (Q24) and on legal pages (Q22). Building on XPay test mode is safe; the launch is not, until the owner has both answers.

The pilot sells seats on trips that agencies run. A trip page exists (spec 0003), but nothing can be bought: there are no dates, no seat counts, no way to reserve, and no payment. The brief calls live inventory "the most important technical feature" (§10) and requires that two people racing for the last seat never both succeed (§13), that seats are held for 10 minutes during checkout (§12), and that payment states, refunds, and settlement stay separate records (§16 to §18). Rule 1 (never oversell), rule 2 (nothing sold is invented), rule 3 (private data), rule 4 (one door per risky system), rule 5 (only the brief's states), and rule 7 (audit) all apply at once.

The forces: the team is one owner executing with an AI pair, on a three day target, on free plans (Supabase Free, Vercel Hobby, which allows one daily cron), with previews and production sharing one database until G3. The payment provider is XPay (owner decision 2026-10-09), whose Individual track goes live without a company; its API turned out to be Stripe shaped (checkout sessions, signed webhooks, idempotency keys, refunds), confirmed from its documentation during this design. Tourists have no accounts, so the database cannot tell one tourist from another through row level security; the server has to be the gatekeeper. Agencies get their portal only at 07 and the founder relays bookings by hand until then. Customer cancellation and refunds (position 10) are deferred past launch; admins refund manually in the XPay dashboard.

Several values had no source before this design: when online sales close before a departure, how a child is defined, how many travelers one booking may hold, how an abandoned hold looks without an "expired" state in the brief, what happens to a payment that lands after the hold, and how a tourist gets back to their booking. Leaving any of these to the build would mean inventing them in code.

## Options considered

### Option 1: Bookings are the holds; seats counted in Postgres under a departure lock; tourist writes only through the server; XPay hosted checkout confirmed by signed webhooks or server lookups (chosen)

A hold is a booking row in `CHECKOUT_HOLD` with `hold_expires_at`. Available seats are always computed from booking rows (`allocated − confirmed − unexpired holds`) inside database functions that first lock the departure row, so holds, confirmations, and seat changes serialize per departure. Expiry is derived from the timestamp; no job has to run for seats to return. Booking tables are closed to the public key; server actions verify Turnstile, a Postgres rate limit, and an HMAC access token, then call locked down functions with the secret key. XPay's hosted page takes the card; only a verified webhook or a server to server lookup moves money states, and anything paid that cannot be honoured is refunded through the API.

**Pros**:
- Rule 1 is correct even if every scheduled job is down; there is no counter to drift.
- One place (the hold and payment functions) owns every seat change, which is what pgTAP and the G1 review need to inspect.
- No anonymous path to the hold function, so the bot check and rate limits cannot be skipped.
- Card data never touches our servers; XPay's idempotency keys and event ids make retries safe.

**Cons**:
- Abandoned holds stay in a "live looking" state forever; every query must apply the expiry rule.
- Every tourist write uses the secret key, so the server code is the only guard on which booking a request may touch (the token check must be right).
- Counting rows on every read costs more than reading a counter (irrelevant at pilot volume).

### Option 2: Separate holds table with seat counters on departures and a scheduled expiry job

Departures store `held_seats` and `confirmed_seats` counters updated in the same transaction as each change; a `holds` table records reservations; pg_cron runs every minute to expire holds and give seats back; the booking is created only when payment starts.

**Pros**:
- Reading availability is a single row read.
- Rows have explicit states, so admin queries need no derived expiry.

**Cons**:
- Seats come back only when the job runs: a stalled job keeps seats hostage, and any bug in a counter update oversells or undersells silently.
- Two records (hold, then booking) and a hand off between them in the middle of checkout.
- An "expired" state for holds is a new state set outside the brief (rule 5) or needs deletion.

### Option 3: Anonymous database functions with a booking token, plus Supabase Realtime for live seats

The browser calls security definer functions directly with the publishable key, passing a booking token; seat counts are pushed to open pages through Realtime.

**Pros**:
- Fewer server round trips; seat counts update on screen without a reload.
- Less use of the secret key.

**Cons**:
- Anyone holding the public key can call the hold function directly and skip Turnstile and the rate limits, which is exactly the fake sell out abuse the brief warns about.
- Realtime on booking data needs its own anonymous access design and adds a moving part for a cosmetic gain (the hold checks again atomically anyway).

## Rationale

Option 1 is chosen because rule 1 is the reason the pilot exists and it must hold even when something else breaks. Deriving availability from booking rows under a row lock means there is no counter to drift and no job whose failure keeps seats away from buyers; the brief's own formula (`AVAILABLE = ALLOCATED − CONFIRMED − ACTIVE HOLDS`) becomes the code. The cost, abandoned holds that look live unless the expiry rule is applied, is a query discipline the admin views (here and at 11) can carry, and it keeps the brief's booking states untouched (owner choice 2026-10-09).

Closing booking tables to the public key follows from the abuse model: a bot check and a rate limit that a caller can bypass are not controls. Because tourists have no identity the database can see, the server is the only place that can bind a request to a booking, and it does so with an HMAC derived token that never sits in the database. Deriving the token instead of storing a hash (the shape first shown in the data model review) was necessary once the design traced the confirmation email: the webhook path must put the link in the email without the tourist's cookie, so the server has to be able to recompute the token from the booking id.

XPay's hosted checkout with signed webhooks fits the "verified payment only" rule the owner approved (Q2): the signature, the 5 minute timestamp window, the mode check, and the event id give replay safety, and the server lookup covers a lost webhook while the return page is open. XPay's 30 minute minimum session outlives the 10 minute hold, so the design leans on the owner's Q13 decision (confirm a late payment when seats are free, refund otherwise) rather than stretching holds. Automatic refunds through the API (owner choice) mean no paid amount is ever stranded; when the API fails, a human is told immediately.

### Choices the owner made in the design conversation (2026-10-09)

| Topic | Choice |
|---|---|
| References | Sources plus a web check of XPay's docs |
| Departure states | `scheduled` and `cancelled` only; sold out, closed, departed are computed |
| Sales cutoff | 24 hours before departure (every booking starts refundable) |
| Cancel a departure with seats sold or held (Q17) | Refused; Q17 stays open for 10 |
| Change date or time | Only while nothing is sold or held |
| Creating departures | Several dates at once, one time, one seat count |
| Low seats wording | 3 or fewer |
| Sold out dates | Shown disabled |
| Child definition | Per trip max age with the child price |
| Babies | Every person takes a seat |
| Group size | 1 to 10, at least one adult |
| Price by date | No, trip price only |
| Pay window | One hold extension (10 minutes) at pay start |
| Expired holds | No new state, derived |
| Failed payment | Retry while the hold lasts |
| Abandoned checkout data | Erase details after 7 days |
| Hold rate limits | 5 per 10 minutes, 2 active per address |
| Turnstile | Managed mode, plain script tag; refuse when it cannot verify |
| Payment attempts | 3 per booking |
| Payment methods | Instant only (card, ValU); no Fawry |
| Paid but cannot confirm | `ADMIN_CANCELLED` with initiator `system` |
| Automatic refunds | XPay refund API, alert on failure |
| Q2 candidate rules | All four approved as rules that never bend |
| Q7 booking access | Secret link only for now |
| Email calls and templates | Plain fetch to Resend; hand written HTML and text |
| Ops email per booking | Yes, one address, no tourist contact details |
| Session versus hold | Keep 10 minutes; late payment rule covers the rest |
| Consent at checkout (Q22) | Policy text, no checkbox; Q22 stays open |
| Save and share | Share sheet or copy link, plus print to PDF |
| Date picker | Scrollable chips |
| Checkout layout | One page |
| Phone field | One field with `+` and country code |
| Nationality | Country list stored as ISO code |
| Admin view before 11 | Bookings list per departure |
| Trust path | Server only with the secret key |
| Reference | `BK-` plus 6 random characters |
| Live seats | Fresh per load and on select |
| Settings | `src/config/platform.ts`, passed into functions |
| Data model | Confirmed as shown (refinements below) |
| Daily cleanup | pg_cron in the database |
| Refund notice | Booking page and email |
| Support link | WhatsApp when the number is set |
| Lost webhooks | XPay retries, return page lookups, daily recheck; changed after the cross check to a recheck every 10 minutes through pg_cron and `pg_net` (XPay documents no retry policy) |
| Trip hidden mid checkout | Honour held seats, alert ops |
| Session replay | On, with inputs and personal data masked |
| Email failure | Booking stands, retried, alerted |
| Agent skills | Vendor Resend, Cloudflare Turnstile, PostHog instrumentation (task 7) |
| MCP servers | Resend and Cloudflare, connected by the owner |

### Calls made without asking

| Call | Pick and why | Runner up |
|---|---|---|
| Seat counting | Sum booking rows under a `for update` lock on the departure; nothing stored to drift | Counters on the departure row |
| Expiry | Lazy, from `hold_expires_at`; correct with no job | pg_cron flipping rows each minute |
| Public seat read | One `security definer` function returning only public departures and a number | Anonymous column grants on departures plus a view (views over bookings would need definer rights anyway) |
| Where checkout functions live | ~~`public` schema with execute for `service_role` only~~ Changed 2026-10-09 by the owner: a separate exposed `api` schema (see below) | An extra exposed schema (now the choice) |
| Access tokens | Two HMACs of the booking id and a version with `APP_HMAC_SECRET`, labelled `checkout-cookie:v1:` (can act) and `booking-link:v1:` (can only view); recomputable by the webhook path for the email link; nothing stored | A random token stored hashed (the email could not carry it); one token for both (a shared link could pay or cancel) |
| One secret | `APP_HMAC_SECRET` with labelled inputs for both tokens and address hashes; one less secret for the owner | Separate secrets |
| Client address | `x-real-ip`, else the first `x-forwarded-for`, which Vercel sets from the connection | Next.js request helpers (removed in recent versions) |
| Rate limiter | Fixed window counter in `rate_limits`; simplest correct shape for "5 per 10 minutes" | Sliding log of timestamps |
| Cairo conversion | In Postgres (`at time zone 'Africa/Cairo'`) through invoker functions, exact across Egypt's daylight saving changes, and RLS still applies | Offset arithmetic in JavaScript |
| Migrations | One per slice (`departures`, `checkout_holds`, `payments`), so slice 03 can merge alone; the seat count function is stubbed in 03 and replaced in 04 | One migration for all three positions |
| XPay client | `fetch`, no SDK (the `@xpayeg/sdk` package is a browser loader for embedded checkout we do not use) | The SDK |
| Line items | One per traveler type, so XPay's page shows the same breakdown as ours; total checked against the booking | One line for the total |
| Webhook idempotency | `payment_events` unique event id plus functions that are idempotent by state | State only |
| Lock order | Booking → payment → departure (refund last) in every path; functions starting from a payment read the booking id unlocked, then lock in order | Payment first (the first draft; the cross check showed booking first functions would deadlock against it) |
| Email in tests | An `outbox` mode writing JSON files, refused on deployments like the fake payment provider | Sending through local SMTP (needs a package) |
| Return and cancel URLs | `appOrigin()` from Vercel's production or branch URL, never the request's host header | Host header |
| Server analytics | `posthog-node` with the browser's anonymous id stored as `analytics_id`, so funnels connect | Server events under the booking id only |
| Booking page hardening | `Referrer-Policy: no-referrer`, `noindex`, token in a query parameter that analytics strip | Token in the path (would be captured in pageview URLs) |
| Late confirm condition | Departure scheduled, not yet left, at the time held (snapshot), seats free; the 24 hour cutoff does not apply to a payment for a hold made before it | Applying the cutoff again (would refund people who held in time) |
| Refund reason naming | `departure_unavailable` covers cancelled or already left, instead of `departure_cancelled` shown in the model review | Separate reasons |
| `cancelled_by = system` | Outside brief §19's initiators (customer, agency, admin); the owner chose it for paid bookings the platform cannot honour, so the record says no person decided it | `admin` |
| Failed token checks | Rate limited at 30 per 10 minutes per address (Q2 rule says "rate limited"); tokens are 256 bits, so this only blunts noise | No limit |
| Departed departures | Frozen (`departure_departed`) | Editable |
| Phone storage | Normalized E.164 (spaces removed) so WhatsApp and admins get one format | As typed |

### Data model refinements after the owner's review

The owner confirmed the model on 2026-10-09. Writing the full value sourcing changed these details, recorded here so the change is visible: `access_token_hash` became `token_version` (tokens derived, see above); `analytics_id` was added (funnel linking, not personal data); `payments.last_checked_at` was added (throttles server lookups); the refund reason `departure_cancelled` became `departure_unavailable`. The cross check then added `bookings.departs_at`, `mandatory_fees`, `free_cancellation_hours`, and `refund_email_sent_at`, and `payments.checkout_url`, `paid_amount_piasters`, and `paid_currency` (owner approved applying all fixes, 2026-10-09).

### Update during the slice 03 build (2026-10-09): the `api` schema

Building slice 03 hit a check from position 01 that the design and the cross check both missed: pgTAP `010` requires that no `security definer` function lives in the exposed `public` schema ("privileged functions stay private"). Spec 0004 had put its definer functions in `public` because PostgREST exposed only `public`. The owner weighed three ways out: an exact allowlist inside that check, a separate exposed `api` schema, or invoker wrappers in `public` over private definer helpers (which would give anon usage on `private`). The owner chose the `api` schema: `public` keeps its simple rule, every function that runs with raised privileges and is reachable through the API sits in one place, and that place gets its own allowlist check. The cost is one more exposed schema to configure on every Supabase project (local config, the cloud dashboard, and `jawla-staging` at G3) and `schema("api")` on each call.

### Cross check (2026-10-09, read only pass on a different model)

A fresh review of the first draft found 13 completeness gaps and 13 soundness issues; the owner chose to apply every recommended fix. The material ones:

- **Money could be stranded.** A failed refund request was never retried, and a payment marked `FAILED` could still be paid at XPay with nothing to catch it. Fixed by the refund retry rule (list XPay's refunds first, same key, only within 24 hours), `FAILED` → `PAID` on a verified paid result, and the recheck scanning recent failed payments.
- **Refund amount.** Refunds now use the amount XPay captured, not the booking total, so an amount mismatch refunds exactly what was taken.
- **Moved departures.** A late payment could have confirmed against a departure moved after the hold; the booking now snapshots the departure time, fees, and cancellation hours, and a late confirm requires the same time.
- **Lock order.** The first draft's payment first order would deadlock against functions that start from a booking; every path now locks booking, then payment, then departure.
- **Server reads.** The service role had no way to read bookings for the loader, status route, booking page, or recheck; it now has `select` on the needed tables, with writes still only through functions.
- **Tokens.** One token served both the cookie and the shareable link, so a shared link could pay or cancel; there are now two labels with different powers, and Sentry strips the token too.
- **Retries and races.** Stale `CREATED` payments, cancel racing a completed payment, retries with seconds left, and attempts burned by XPay outages each got an explicit rule.
- **Recheck cadence.** XPay documents no webhook retry policy, so the owner moved the recheck from daily to every 10 minutes.
- **Smaller gaps.** Error details and a full code and message table, page states for open payments and returns without the cookie, email idempotency, settings homes, Cairo daylight saving times, IPv6 hashing, and the advisory lock for the active holds limit.

### XPay facts this design rests on (read 2026-10-09 from docs.xpay.app)

- API base `https://api.xpay.app` for test and live; `Authorization: Bearer <key>`; secret keys `sk_test_` and `sk_live_`, publishable `pk_test_` and `pk_live_`.
- `POST /checkout/sessions`: `lineItems` with `priceData.unitAmount` in minor units (piasters), `currency`, `metadata`, `afterCompletion.redirect.url` (supports `{CHECKOUT_SESSION_ID}`), `cancelUrl` for hosted mode, `customerEmail`, `locale` (`ar`, `en`), `paymentMethodTypes` (`card`, `fawry`, `valu`, `apple_pay`), `expiresAfterMinutes` (minimum 30, default 24 hours). Returns `id` and `url`.
- `GET /checkout/sessions/{id}`: `status` (`open`, `completed`, `expired`), `paymentStatus`, `paymentIntentId`, `chargeId`. `POST /checkout/sessions/{id}/expire` works while open.
- Webhooks: header `XPay-Signature: t=<unix>,v1=<hex>`, `HMAC-SHA256` over `"<t>.<raw body>"`, 300 second tolerance; payload `id` (event id), `type`, `data`, `created`, `livemode`; session metadata is included. Events: `checkout.session.completed`, `checkout.session.expired`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `charge.refunded`, `refund.created`. Endpoints registered in the dashboard or with `POST /webhook-endpoints`; secret prefix `whsec_`. Retry policy not documented.
- Refunds: `POST /refunds` with `paymentIntentId` or `chargeId`, optional `amount`; statuses `pending`, `succeeded`, `failed`.
- `Idempotency-Key` header (up to 255 characters, kept 24 hours per account and environment); a replayed request returns `Idempotent-Replayed: true`.
- Fawry is asynchronous (the customer pays later at an outlet); cards and ValU are synchronous.
- Test mode: test cards such as `5123 4500 0000 0008`; the expiry date chooses the outcome (`01/39` success, `05/39` declined, `01/27` insufficient funds, `08/28` timeout).
- Not found in the docs on 2026-10-09: the webhook retry schedule, whether refunds complete in test mode, payment method availability per account. The retry schedule has since been documented (see the update below); the other two are checked on the owner's test account (S1).

### Update 2026-10-12: XPay facts read again, and what changed after the build

XPay's documentation now publishes more than it did on 2026-10-09. The full answer table per question is in `docs/xpay-support-brief.md` section 9. The facts that touch this design:

- Webhook retries are documented: any non 2xx, a 30 second timeout, or a connection error fails an attempt. Live mode retries 13 times over about 3 days, test mode 5 times over about 2 hours 35 minutes. The same event can still arrive twice and order is not guaranteed, so idempotency by event id stays. The 10 minute recheck stays as the safety net.
- `refund.failed` exists and fires when a bank rejects a refund; the endpoint registers seven events, not six.
- The hosted page has no Cancel or Back button. `cancelUrl` fires only when an attempt fails. The tourist who leaves returns through the browser, and the checkout page shows the open payment.
- A refund debits the available balance at once and the dashboard can refuse it for lack of balance, so money should stay in the XPay balance until trips depart.
- `paymentMethodTypes` must name types that are enabled on the account, or session creation fails. ValU needs a total of at least EGP 50 to be shown.
- There is no list endpoint for sessions or payments, only for refunds, which confirms the recheck by stored session id.
- Still unknown and to be asked: whether an Individual account may collect money for agencies, fees, the payout schedule, limits, disputes, and legal page requirements.

Changes after the build, found by the fresh G1 security review and fixed with the owner's approval ("Everything code side", 2026-10-11). None changes a design decision; they tighten what the criteria already promised:

- The booking link carried its token in the address, which session replay would have sent to PostHog and Sentry (AC-28, AC-33). The link now passes through `/open`, which keeps the token out of the address and sets a view cookie.
- A hold extension could race a new hold on the same departure (rule 1): `checkout_start_payment` now takes the departure lock before it reads the clock.
- The recheck now also covers payments we failed as `cancelled`, uses `created_at` when a refund has no `requested_at`, and lists XPay's refunds first (AC-30).
- A refund below the captured amount made in the XPay dashboard is no longer recorded as a full refund (AC-24).
- A GET could expire an open payment on a cookie alone: the cancel URL now needs its signed value (AC-25).
- Per address limits were shared by everyone on one network: failed link checks now count per address and booking (AC-28), and Pay is limited to 6 per 10 minutes per address (AC-21).
- Headers, deployment detection, cookie names, and the XPay page host are tightened (AC-35). A refunded duplicate payment now emails the tourist (AC-26).

## References

**Project sources**:
- `docs/brief/pilot-features.md` §1, §3, §6, §10 to §17, §19 to §22, §35 to §38, §43 (tests 1 to 4)
- `context/project-overview.md` §4 rules 1 to 7 and the candidate rules approved in this design
- `context/progress-tracker.md` decision log 2026-10-09 (XPay, Q13, Q15, Q16, Q23, scope and process for 03 to 05)
- `context/architecture.md` (staff auth helpers, audit pattern, trips and media), `context/code-standards.md` (tests first list, money and time, public reads)
- Specs 0002 (audit trigger, guards, `caller_kind`) and 0003 (trip page, placeholders, extra costs paid on site, `023` race test pattern)
- `src/lib/payments/` (the existing seam and fake provider), `src/config/platform.ts`
- Installed skills `supabase` and `supabase-postgres-best-practices` (row locks, short transactions, pg_cron)

**Practices & standards**:
- Pessimistic row locking (`select ... for update`) for check and write in one transaction
- Idempotency keys for money operations; event id deduplication for webhooks
- HMAC webhook signatures with a timestamp tolerance to stop replays
- Hosted payment pages to keep card data out of scope (PCI DSS)
- Data minimisation and retention limits for personal data
- Consistent lock ordering to avoid deadlocks

**Links** (web checked during the design conversation, 2026-10-09):
- XPay docs index for agents: https://docs.xpay.app/llms.txt
- XPay OpenAPI specification: https://docs.xpay.app/openapi.json
- XPay checkout session overview: https://docs.xpay.app/en/integrate/checkout-session/overview
- XPay line items and pricing: https://docs.xpay.app/en/integrate/checkout-session/line-items-and-pricing
- XPay verifying webhook signatures: https://docs.xpay.app/en/integrate/webhooks/verifying-signatures
- XPay asynchronous payments: https://docs.xpay.app/en/integrate/asynchronous-payments
- XPay refunds: https://docs.xpay.app/en/integrate/refunds
- XPay idempotency: https://docs.xpay.app/en/integrate/idempotency
- XPay test mode: https://docs.xpay.app/en/get-started/test-mode
- Resend, Cloudflare Turnstile, and PostHog Node SDK documentation: none verified in this session (cited by name; the vendored skills in task 7 carry their conventions)
