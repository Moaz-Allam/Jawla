# 0010. Support links and analytics audit (position 12)

**Date**: 2026-11-29
**Status**: Accepted (AC-7 live check passed 2026-12-05; recorded in the progress tracker)

## Summary

Brief §22 wants a prefilled WhatsApp "Contact support" link on the trip, confirmation, booking, and
cancellation pages, and brief §38 lists 11 events to track. Almost all of it shipped with earlier
positions. This position closes the one real gap (the trip page shows a plain text line, not a link)
and proves every event fires: an automated test catches each browser event before it leaves the
machine, unit tests cover the three server events, and one live look in PostHog checks that real
events arrive without personal data. No database change.

## Context

Support is the founder on WhatsApp Business, never a support system and never an agency contact
(brief §22). Positions 04 to 06a built the shared WhatsApp helper (`whatsAppSupportUrl` in
`src/lib/bookings/support.ts`), `SupportLine` (prefilled "Hi, I need help with booking BK-…") on
checkout, the payment return page, and every state of the booking page, the support link in booking
emails, the home support band, and the footer. The trip page still renders only "WhatsApp support
coming soon" as text, whatever the configured number. Tourist cancellation (position 10) is deferred
past launch, so the "cancellation page" is the booking page in its cancelled states, which already
carries `SupportLine`.

Each position added its own §38 events through the typed door (`track` in
`src/lib/observability/analytics.ts`, `captureServerEvent` in `server-analytics.ts`). All 11 brief
events have a call site, but nothing proves they reach PostHog: e2e builds run with no PostHog token,
so every `track` is a silent no op, and the PostHog connector reads the wrong project (owner step S9).
`checkout_abandoned` fires only while the checkout tab is open (the hold expires on screen, or the
tourist taps Cancel); a closed tab sends nothing.

Rule 3 (no personal data in analytics) and rule 10 (secrets never reach the client) bind every event.
Nothing here touches money, seats, or the database.

## Requirements

**User stories**:
- As a tourist on a trip page, I want to ask Leal about this trip on WhatsApp in one tap, with the
  trip already named, so I do not have to explain which trip I mean.
- As the founder, I want every event the brief lists to really arrive in PostHog, without personal
  data, so the numbers after launch can be trusted.

**Acceptance criteria**:

- **AC-1**: On `/trips/<slug>` and `/ar/trips/<slug>`, when `NEXT_PUBLIC_SUPPORT_WHATSAPP` is a valid
  number (the `whatsAppSupportUrl` rule), the existing support line in the same spot becomes a
  "Contact support" link (same look and attributes as `SupportLine`: `target="_blank"`,
  `rel="noopener noreferrer"`, at least 44 pixels, chat icon) to `https://wa.me/<digits>?text=<message>`.
  The message is `trip.support.message`: English "Hi, I have a question about the trip “{title}”:
  {url}", Arabic the same in Arabic, where `{title}` is the trip's title (English only content, Q20)
  and `{url}` is `appOrigin()` plus the page's own localized path (`/trips/<slug>` or
  `/ar/trips/<slug>`). Without a valid number the line stays "WhatsApp support coming soon". In the
  admin preview the line stays plain text, never a link (a draft's address is not public).
  *Amended 2026-12-05 by spec 0013 round 4, AC-20 (owner):* without a number the trip page help block
  is hidden, so no "coming soon" text shows on any customer page.
- **AC-2**: Every page brief §22 names carries the prefilled support link to our number only, never an
  agency phone or WhatsApp: the trip page (AC-1), the checkout page, the payment return page, and the
  booking page in every state, cancelled states included (the cancellation page until position 10),
  each with the booking reference in the message. E2E proves each of these (the return page only
  shows for a moment before it moves on, so it is covered through the same `SupportLine` the checkout
  and booking pages use; amended during the build): with a test number set,
  the link's address starts `https://wa.me/<test digits>?text=` and its decoded text contains the
  trip title (trip page) or the booking reference (the others), and no agency contact appears on
  these pages.
- **AC-3**: The brief §38 events map one to one to typed events, each fired at one place
  (inventory in *Feature design*). Nothing is renamed; `search_submitted` and `filters_applied`
  (spec 0005) stay as extras. "Checkout abandoned" is measured as the PostHog funnel
  `checkout_started` without `payment_attempted` for the same visitor; the `checkout_abandoned` event
  stays as the in tab signal (expired on screen, or cancelled) and is documented as partial.
- **AC-4**: The e2e build runs PostHog in the browser with the fixed fake token `phc_e2e_local_only`
  and no PostHog host (so the server client stays off), and its `/ingest` proxy (`next.config.ts`,
  only when `LEAL_E2E_INGEST` is set at build) points at a local sink (`e2e/support/ingest-sink.mjs`,
  started by Playwright as a second web server) instead of PostHog. The sink answers config and flags
  calls with an empty valid reply and records each captured event (decoding gzip or base64 bodies);
  tests read them from it. Every page, browser context, and beacon goes there, so nothing leaves the
  machine even if a test forgets a helper. (Amended during the build, 2026-11-29: a per context
  Playwright route would miss the 30 plus contexts the specs open themselves.)
- **AC-5**: E2E asserts each browser event fires once on its trigger with its expected properties:
  `homepage_viewed` (home), `trip_viewed` (trip page), `agency_viewed` (agency page),
  `compare_started` (first pick), `compare_viewed` (`/compare` with 2 picks), `checkout_started`
  (Reserve Now), `checkout_abandoned` (Cancel on checkout, `reason: "cancelled"`), and
  `payment_attempted` (Pay, sent by beacon before the fake provider page). For every recorded event,
  no property name or value holds an email address, a phone number, a traveler name, or a booking
  access token.
- **AC-6**: Unit tests assert the three server events: `payment_succeeded` and `booking_confirmed` on
  a verified payment confirming a booking, and `cancellation_requested` on an admin cancel; each uses
  the booking's `analytics_id` as the distinct id when present (else the booking id with person
  processing off) and sends only its allowed properties. Existing tests that already cover a case
  count; gaps get a test.
- **AC-7**: Before gate G2, once the owner points the PostHog connector at the Leal project (S9), the
  live check is recorded in the progress tracker: each of the 11 events seen in PostHog from one
  click through on production or a preview, with its properties free of personal data, and the
  abandonment funnel (AC-3) saved in PostHog.

## Options considered

### Option 1: Fix the trip page gap, prove events with intercepted e2e, live check once

Change only what is missing (the trip page link), and add proof: a Playwright fixture that captures
browser events locally, unit tests for server events, and one live look in PostHog.

**Pros**:
- Smallest change before launch; no migration, no new event.
- Proof runs on every PR, so a later change that breaks an event fails CI.

**Cons**:
- `checkout_abandoned` stays partial; the real number comes from a funnel, not one event.
- The fake token makes posthog-js active in e2e builds, adding requests the fixture must handle.

### Option 2: Also send `checkout_abandoned` from the server when a hold expires unpaid

The 10 minute reconcile job reports each hold that expired unpaid, marked once in a new column.

**Pros**:
- An exact abandonment count as one event, closed tabs included.

**Cons**:
- A migration, a new job step, and idempotency work before launch, for a number the funnel already
  gives.

### Option 3: Manual live check only

Click through once and read PostHog Live Events; no new tests.

**Pros**:
- No test code.

**Cons**:
- Nothing stops a later change from silently breaking an event; depends on S9 being fixed first.

## Decision

**Chosen option**: Option 1: fix the trip page gap, prove events with intercepted e2e, live check once.

The trip page gets the prefilled WhatsApp link; every §38 event gets an automated proof on every PR
and one live check before G2.

## Rationale

The brief ranks working transactions over advanced features, and the launch date has already
passed, so the change stays small: the only missing piece of §22 is the trip page link, and every §38
event already has a call site. What is missing is proof, and only a test in CI keeps that proof true
after launch (Option 3 checks once). The funnel answers "how many abandoned" without a migration
(Option 2); the owner chose it. A `support_clicked` event was offered and declined (brief §40: ask
before adding beyond the list).

## Feature design

**Data model sketch**: none (no migration).

**API surface**: no new endpoints or actions. Changed: `TripPageView` support line (server
component). Test only: the e2e PostHog fixture.

**Event inventory** (brief §38 → typed event):

| Brief event | Event | Fires in | Side | Properties |
|---|---|---|---|---|
| Homepage visit | `homepage_viewed` | `discovery-events.tsx` | browser | `locale` |
| Trip viewed | `trip_viewed` | `trip-viewed.tsx` | browser | `trip_id`, `trip_slug`, `locale` |
| Agency viewed | `agency_viewed` | `agency-viewed.tsx` | browser | `agency_slug`, `locale` |
| Compare started | `compare_started` | `compare-store.ts` | browser | `trip_id`, `source` |
| Compare completed/viewed | `compare_viewed` | `compare-page-parts.tsx` | browser | `trip_count`, `trip_1..3` |
| Checkout started | `checkout_started` | `departure-picker.tsx` | browser | `booking_reference`, `trip_id`, `departure_id`, … |
| Checkout abandoned | `checkout_abandoned` + funnel | `checkout-hold.tsx` | browser | checkout props, `reason` |
| Payment attempted | `payment_attempted` | `checkout-hold.tsx` (beacon) | browser | checkout props |
| Payment successful | `payment_succeeded` | `payment-flow.ts` | server | booking props |
| Booking confirmed | `booking_confirmed` | `payment-flow.ts` | server | booking props |
| Cancellation requested | `cancellation_requested` | `operations-actions.ts` | server | `initiator`, `refund_percent` |

**Value sourcing**:

| Action | Value | Source |
|---|---|---|
| Trip support link | support number | `NEXT_PUBLIC_SUPPORT_WHATSAPP` (validated by `whatsAppSupportUrl`) |
| Trip support link | trip title | `trip.title` already loaded by the trip page |
| Trip support link | page address | `appOrigin()` (`src/lib/site.ts`) plus `/trips/<slug>`, `/ar` prefix for Arabic |
| Trip support link | message wording | `messages/{en,ar}.json` `trip.support.message` (new), `trip.support` (existing "coming soon") |
| Other support links | booking reference | the booking already loaded (`SupportLine`, unchanged) |
| E2E fixture | fake token | `scripts/e2e.mjs` env, `NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN=phc_e2e_local_only`; `NEXT_PUBLIC_POSTHOG_HOST` stays unset |
| E2E support assertions | test number | `scripts/e2e.mjs` env, a fixed test number (not the real one) in `NEXT_PUBLIC_SUPPORT_WHATSAPP` |
| Abandonment number | funnel | PostHog insight saved during the AC-7 live check |

**Key invariants**:
- Support links point only to our number; agency contacts never appear on public pages (brief §22, rule 3).
- No event carries personal data (rule 3); the existing `scrubPii` and `before_send` scrubbing stay the only path.
- E2E never sends anything to PostHog (AC-4).

**Security model**: public pages only; no new data read. The WhatsApp message holds the public trip
title and public page address only. The fake token is not a secret and is never used outside the e2e
build. Rule 10 holds: no new secret.

**Configuration required**: no new production variable. `scripts/e2e.mjs` sets the fake token and a
test support number for e2e builds only. Owner step S7 (the support number in the Vercel Preview
environment) stays open.

**Critical test scenarios**:
- Happy path: trip page with the test number shows "Contact support" whose decoded text names the
  trip title and its address, EN and AR, verifies **AC-1**, **AC-2**.
- Without the number: the trip page shows no support block and no link (was "coming soon" text until
  spec 0013 round 4, AC-20), verifies **AC-1**.
- Booking pages: checkout, return, and a cancelled booking page link carry the reference, verifies **AC-2**.
- Event journey: home → trip → agency → compare → Reserve → Cancel, then a second hold → Pay, each
  event recorded once with expected properties and no personal data, verifies **AC-4**, **AC-5**.
- Leak guard: any request to `*.posthog.com` fails the test, verifies **AC-4**.
- Server events: payment confirm and admin cancel unit tests, verifies **AC-6**.

## Build plan

Tracer bullet order; each slice is small and testable on its own.

1. Trip page support link: `TripPageView` builds the URL with `whatsAppSupportUrl`, `appOrigin()`, and
   the new `trip.support.message` (EN and AR); text only in preview and without a number; unit test
   for the message and address, satisfies **AC-1**.
2. E2E env: set the fake PostHog token and the test support number in `scripts/e2e.mjs`; add the
   shared fixture that intercepts `/ingest/**`, decodes and records events, and aborts `*.posthog.com`;
   make every spec use it, satisfies **AC-4**.
3. Support link e2e: assert the trip, checkout, return, and cancelled booking page links (address,
   decoded text, no agency contact), EN and AR for the trip page, satisfies **AC-2**.
4. Event journey e2e: one journey asserting the 8 browser events and the personal data guard,
   satisfies **AC-5**.
5. Server event unit tests: confirm or add coverage in `payment-flow.test.ts` and
   `operations-actions.test.ts`, satisfies **AC-6**.
6. Docs: the event inventory and the abandonment funnel definition in `context/architecture.md`, the
   `analytics.ts` comment updated ("position 12 audited"), satisfies **AC-3**.
7. Live check after S9: read PostHog Live Events from one click through, save the funnel, record it
   in the progress tracker, satisfies **AC-7**.

## Consequences

**Positive**:
- Every brief §22 page has a working, prefilled support link.
- A broken event now fails CI instead of going unnoticed after launch.

**Negative / tradeoffs**:
- `checkout_abandoned` stays partial by design; anyone reading PostHog must use the funnel for the
  real number.
- E2E builds now load posthog-js, so every spec depends on the fixture; a spec that skips it would
  try to reach PostHog and fail the leak guard.
- The live check depends on the owner fixing S9 before G2.

**Neutral**:
- No migration, no new event, no new production variable.

## Follow-up

- [ ] Owner: point the PostHog connector at the Leal project (S9) before G2, so AC-7 can run.
- [ ] Owner: add `NEXT_PUBLIC_SUPPORT_WHATSAPP` to the Vercel Preview environment (S7).
- [ ] Position 10 (after launch): its tourist cancellation page reuses `SupportLine`, and a tourist
      cancel sends `cancellation_requested` with `initiator: "customer"`.
