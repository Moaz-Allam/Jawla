# Code standards

*v2, 2026-09-26. Only rules decided so far; add a rule when a real decision makes it, delete it when
it stops being true.*

## Testing

| Layer | Tool | Location |
|---|---|---|
| Migrations, RLS, DB functions, triggers, constraints | pgTAP via `supabase test db` | `supabase/tests/` |
| Data layer, business logic, server actions | Vitest | next to the code (`*.test.ts`) |
| End-to-end journeys, mobile viewports | Playwright | `e2e/` |

**Tests-first (failing test before code) on these paths:**

- Every RLS policy: prove who can and cannot read/write, including anonymous, another agency, and
  agency vs admin (rule 3). Includes storage bucket policies for verification documents.
- Inventory DB functions: hold, confirm, release/expire, allocation change. Concurrency test: two
  sessions racing for the last seat, exactly one wins (rule 1).
- Price/total computation and the booking snapshot (rule 2).
- State transitions for booking, payment, refund, settlement; illegal transitions rejected (rule 5).
- Refund eligibility at the 24h boundary, by initiator (brief §19).
- Payment callback: bad signature rejected, replay idempotent, late payment after hold expiry.
- Audit-log triggers write who/when/old/new (rule 7).
- Anything inside a single door (rule 4) and tourist booking access.

**The brief's 10 launch scenarios (brief §43) each become an automated test** in the position that
builds the behavior; the table in `build-plan.md` names which.

Everything else: tests land with the code, in the same change.

## Money and time

- Amounts: integer piasters + currency code `EGP`. Never floats. Format for display at the edge only.
- Commission: read from config, never a literal (rule 6).
- Timestamps: `timestamptz`. Departure-relative rules (24h cancellation, settlement eligibility) are
  computed against the departure's instant in the DB, not the browser clock.

## i18n

- No hardcoded user-facing strings in components; every string lives in `messages/en.json` and
  `messages/ar.json`, added to both in the same change.
- Logical CSS/Tailwind classes only (physical-direction classes fail CI).
- Format money and dates with `Intl` for the active locale.

## Logging and analytics

- Server code logs only through `src/lib/observability/logger.ts` (OpenTelemetry → PostHog Logs).
- Analytics events only through typed helpers in `src/lib/observability/analytics.ts`.
- **Never send tourist PII** (name, email, phone, nationality) or secrets to logs, events, or replay.
  Use booking reference / internal IDs, and trip ids/slugs (keys containing `name`, `email`,
  `phone`, `contact`... are dropped by `scrubPii`). Session replay masks all inputs; any element that
  displays PII gets `data-ph-mask` (masks replay text) and class `ph-no-capture` (excluded from
  autocapture). URL query params `token`, `email`, `phone`, `code` are stripped before sending,
  including the page URL inside replay data (`scrubRecordingEvent` in Sentry's
  `beforeAddRecordingEvent` and PostHog's `before_send` for `$snapshot`).

## Validation and errors

- Every server action and route handler parses input with Zod before use.
- Customer-facing errors are plain and actionable, never raw codes (brief §37), e.g. "We couldn't open
  the payment page just now. Please try again in a moment." / "Your seat reservation expired. Please check
  availability again." Log the technical detail server-side.

## Naming and layout

Set at position 00 (2026-09-27):

| Path | Holds |
|---|---|
| `src/app/[locale]/` | Routes (EN unprefixed, AR under `/ar`); `src/app/global-error.tsx` is the only route file outside it |
| `src/lib/<area>/` | Domain modules (data access, logic) per area, e.g. `src/lib/bookings/` |
| `src/lib/payments/`, `src/lib/email/`, `src/lib/supabase/admin.ts` | Single doors (rule 4); import doors only via their `index.ts` |
| `src/lib/observability/` | `logger.ts` (server), `analytics.ts` (client), `pii.ts` |
| `src/config/` | `brand.ts`, `platform.ts` (commission, hold TTL, cancellation window) |
| `src/i18n/`, `messages/` | Locale routing and all user-facing strings |
| `supabase/migrations/`, `supabase/tests/database/` | Schema and pgTAP tests |
| `e2e/` | Playwright journeys (390px first); run only via `npm run test:e2e` (local Supabase, seeded per run) |
| `src/components/ui/`, `src/components/<area>/` | Shared UI primitives; area components (staff, admin). Register in `ui-registry.md` |
| `scripts/` | Repo checks and dev helpers |

- Unit tests sit next to the code as `*.test.ts`.
- Import app code through the `@/` alias (`@/lib/...`), not long relative paths.

## Server / client boundary

- Modules that read secrets or bypass RLS import `server-only`: `src/lib/supabase/server.ts`,
  `admin.ts`, `src/lib/payments/index.ts`, `src/lib/observability/logger.ts`.
- Client components never import those modules. Data loads in server components; writes go through
  server actions or route handlers.
- `src/proxy.ts` (Next 16's middleware) only routes locales and refreshes the Supabase session; no
  business logic there.

## Staff auth guards (position 01)

- Every staff server action starts with `requireStaff()` or `requireAdmin()` (`src/lib/auth/session.ts`)
  and returns its `{ ok: false, code }` unchanged; nothing (not even a secret key call) runs first.
  Only the password change passes `allowMustChangePassword`.
- Every staff page calls `guardStaffPage` / `requireStaffPage` itself; layouts are frames, not gates.
- Writes use the user's own session (RLS + guards apply, audit names them); the secret key only
  where Supabase requires it (see architecture.md, Staff auth).
- Database refusals: `dbErrorCode(error)` → known code or throw. New guard codes go in
  `src/lib/db/errors.ts` and `messages/*.json` together.
- Client forms submit through `useFormAction` (`src/components/ui/use-form-action.ts`), not
  `<form action>`: React 19 clears uncontrolled fields after an action even when it returns an error.
  Every such form has `method="post"` and its submit button `disabled={!ready}` (`useHydrated`), so a
  submit before hydration can't fall back to a native GET that puts typed values in the URL.
- Every exported staff server action is covered by `src/lib/actions/guards.test.ts` automatically;
  add new action modules to its imports.
- Staff PII and secrets on screen (email, phone, temporary password): wrap in `data-ph-mask` +
  `ph-no-capture`. Temporary passwords are returned once and never stored or logged.
- Admin UI strings live in `messages/en.json` under `admin` only (the admin area is English only,
  spec 0002); every other staff string is in both files.

## Public reads and media (position 02)

- Public pages read only through `createPublicClient()` (`src/lib/supabase/public.ts`), never the
  cookie client: what a tourist sees must not depend on who is signed in.
- Every query a public page runs names its columns, embeds included. Anon has column grants only, so
  `select *` fails; a new public column needs a grant in a migration and a pgTAP assertion.
- New tables start with `revoke all on <table> from anon, authenticated, service_role`, then grant
  exactly what the spec lists; new functions revoke PUBLIC execute explicitly.
- Uploads: the server generates every storage path (random uuid, never reused); type and size are
  checked in the browser, by the bucket, and by the database guard; SVG is never accepted. The browser
  re-encodes photos to JPEG before upload (no location metadata reaches storage).
- Trip content is English plain text: render it escaped, mark each content block `lang="en"
  dir="auto"`, split paragraphs on blank lines (`paragraphs()`), never auto link.
- Numbers on Arabic pages use Western digits: format with `localeTag(locale)`
  (`ar-EG-u-nu-latn`) from `src/lib/trips/format.ts`; ICU messages get preformatted numbers for
  display and raw numbers only for plural selection.
- Server logs identify trips and media by id; never log storage paths (the PII scrubber can mistake
  their digit runs for phone numbers).
- A refused media insert removes only uploaded files that no media row references (a replayed call
  must never delete a live photo). Files in the `media` bucket are never replaced in place.
- State names in an audited `status` column are letters and underscores only: the audit trigger
  writes `<entity>.<lower(status)>`, which must match the `audit_log` action format.

## Departures and the api schema (position 03)

- A security definer function the API calls goes in the `api` schema, never `public` (pgTAP 010 refuses it there). Add it to pgTAP `005`'s list with exactly the roles that may execute it, revoke everything from `public, anon, authenticated, service_role` first, then grant. Call it with `supabase.schema("api").rpc(...)`.
- Seat numbers are only ever read from `api.trip_departures` or `api.admin_trip_departures`; never compute or store them in app code (rule 1).
- Departure times: Cairo wall clock in, `private.cairo_instant` converts; display with the helpers in `src/lib/departures/time.ts`. Compare instants with `Date.parse`, never as strings (Postgres and JavaScript format them differently).
- Refusals that need values (a date, a floor) carry JSON in the error detail; read it with `dbError()` and pass it to the message.

## Checkout and tourist access (position 04)

- Tourists have no database access. A checkout action proves what it must first (Turnstile and the
  address limits for a new hold; the `leal_ck_<reference>` cookie token for anything on an existing
  booking), then calls one `api.checkout_*` function through `createAdminClient()`. Never give the
  browser a booking id or a token it could replay elsewhere.
- Tokens are HMACs from `src/lib/bookings/tokens.ts` (`checkoutToken`, `linkToken`,
  `paymentCancelToken`), compared with `tokenMatches` (constant time), never stored. A missing or
  wrong token renders the normal 404. Cookie names only from `checkoutCookieName` /
  `viewCookieName` (they add `__Host-` on deployments).
- A token never stays in a page address: a link carrying one goes to a route handler that checks it,
  sets an httpOnly cookie, and redirects to the clean page (`/bookings/<ref>/open`). A GET never
  changes state on a cookie alone; it needs a token bound to the URL (the cancel URL's `ct`).
- Addresses are stored only as `clientHash(addressKey(raw))` (IPv6 by its /64). Settings for holds
  come from `platform.ts`, passed into the database function, never from the browser.
- `isDeployment()` and `appOrigin()` in `src/lib/site.ts`: secrets fail closed on deployments, test
  keys and local fallbacks only off them. Never build a URL from the request's Host header. Any
  production build is a deployment unless `LEAL_LOCAL_RUN=1` (end to end wrapper, CI build, a local
  `next start`); never set it on Vercel.
- Response headers (CSP and hardening) come only from `src/lib/security/headers.ts`. A new third
  party script, frame, or fetch target needs its origin added there, with a test.
- E2E visitors that reserve use `visitorAddress()` (their own `x-real-ip`) so the per address
  limits never mix runs.

## Payment, emails, and the booking page (position 05)

- State moves only on verified facts (rule 8): a webhook the provider door verified, or
  `getCheckout()` with a captured amount. Apply them only through `applyPaymentResult` /
  `applyRefundResult` (`src/lib/bookings/payment-flow.ts`), which call one `api.*` function each.
  Never branch on the return URL or `?payment=cancelled` beyond asking the server to settle.
- Outside work (refund requests, emails, server events) runs after the database committed and
  never throws back into the payment path: alert with `raiseAlert()` and let the next delivery,
  return page check, or recheck retry. Webhook routes defer it with `after()`.
- Before a new payment attempt or a cancel, settle the open payment (`settleOpenPayment`): expire,
  look up, apply. "Unavailable" stops the action; the tourist is told nothing was charged.
- Hold expiry decided inside a database function after it waited on locks uses `clock_timestamp()`,
  not `now()` (the transaction start); seat counts still use `now()`, so a late result adds back its
  own seats when the count still holds them.
- Alerts that a retry loop can raise again (refund failures, stuck refunds) fire once per record,
  marked in the database (`refunds.last_error_at`); the recheck summary reports only state changes.
- "Open payment" and "expired hold" come only from `isOpenPayment` and `holdEndedWithoutPayment`
  (`src/lib/bookings/status.ts`): a hold is never shown as expired while a payment is open, and a
  `CREATED` payment older than `STALE_CREATED_SECONDS` is dead, not open.
- Idempotency keys: payment id for XPay sessions, refund id for XPay refunds,
  `<booking id>:<kind>` for booking emails. Mark an email sent only after the provider accepted it.
- Provider and email settings are read only inside their doors (`XPAY_*` in `src/lib/payments/`,
  `RESEND_API_KEY` in `src/lib/email/`, `WORKERS_AI_*` in `src/lib/ai/`; lint enforced). Payments, Turnstile, `APP_HMAC_SECRET`, and
  `CRON_SECRET` fail closed on deployments; email degrades (skipped with a warning).
- URLs given out (return, cancel, booking link, admin link) come from `src/lib/bookings/links.ts`,
  built on `appOrigin()`; `LOCAL_APP_ORIGIN` only off deployments. XPay's `{CHECKOUT_SESSION_ID}`
  placeholder must stay unencoded.
- The booking page loader never selects tourist contact columns, so the shared link stays safe.
  Ops emails take no tourist name, email, phone, or nationality (tests assert it).
- Unit tests stub the secret key client with `supabase-mock.test-helper.ts`; end to end tests pay
  through the fake provider's hosted page and read emails from `.outbox/` (`e2e/support/payments.ts`).

## Discovery lists (position 06a)

- Public lists start from `loadVisibleTrips()` and stay pure functions over its array
  (`src/lib/discovery/listing.ts`, `home.ts`, `seo.ts`); never add a query per trip. Dates and seats
  for a page come from one `loadNextDepartures(ids)` call.
- Every listing parameter goes through `parseListingParams` and back out through `listingQuery`;
  links that change one part use `withChanges` (it resets the page). Never read `searchParams`
  directly in a page.
- Search text never reaches the database, analytics properties, or logs; the address scrubbers
  strip `q` (tested in `pii.test.ts`).
- A field id must be unique on its page: pass `id` to `Field` whenever two forms share a field name
  (the destinations admin lists one rename form per destination).
- End to end journeys that visit an Arabic page and then an English one use `/en/...` paths: the
  locale cookie would otherwise send an unprefixed path to Arabic. Run the suite locally with
  `-- --workers=2` (more workers time out under load).

## Error handling

- Expected failures (seats no longer available, hold expired, invalid input) are return values:
  `{ ok: true, data } | { ok: false, code }`, where `code` maps to a message in `messages/*.json`.
- Unexpected errors throw; Sentry captures them (`onRequestError`, `global-error.tsx`). Log context
  with `logger.error` using IDs and booking references, never PII.
- Never show raw error text to users (brief §37).

## Display currency (position 06b)

- Converted amounts come only from `convertPiasters` and `formatUnits` (`src/lib/fx/convert.ts`), never a float multiply; filter bounds only from `piasterBounds`. Never store, snapshot, email, or send a converted amount to the payment provider.
- Server components read the visitor's currency and fresh rates only through `displayContext()` (one read per request); show an estimate with `PriceEstimate` or `estimateText`, and the page's one note with `RatesNote`.
- Adding a display currency is a migration (the `fx_rates.currency` check) plus `platform.displayCurrencies`; a unit test ties the two.
- `supabase db query --local` (the e2e `localSql` helper) runs one SQL statement per call; combine steps into one statement (an upsert) or make several calls.

## Agency pages (position 08a)

- Public agency text (About, the title, the office area, both names, photo captions) goes through `containsContact` (`src/lib/agencies/contact.ts`) in its Zod schema; the database refuses the same text (`private.contact_in_text` in the agency and agency media guards, code `contact_in_text`). Change one, change the other, and keep the examples in `agencies.test.ts` and pgTAP `080` in step.
- Media actions for any owner share `src/lib/media/server.ts`: a refused registration hands its files to `removeMediaFiles(supabase, paths, context)`, which calls `api.release_media_files` in the caller's own session and deletes in R2 only the keys the database released: never a file in use (a media row, a logo, a poster, a destination or hero image), never another agency's, and never one reserved under 30 minutes ago (spec 0027 security review; the sweep takes those later). Never delete an R2 object the database did not release. The admin `MediaManager` takes an `owner`; add an owner kind there instead of copying the component.
- Agency lists and pages stay pure functions over `loadVisibleTrips()` plus the two profile reads; the agency list's URL state goes through `parseAgencyListParams` and out through `listingQuery(agencyListLink(state))`.
- A positioned element placed with logical insets (`start-*`, `end-*`) never carries its own `dir`: its start would follow that `dir`, not the page's. Put `dir="ltr"` on an inner span (the gallery counter sat under the Gallery button on Arabic pages until 08a).
- `PublicHeader` options are opt in (`currency`, `nav`): checkout, payment return, and booking pages pass neither, so they keep the minimal header.
