# Build plan

*v2, 2026-09-26. Build order derived from the brief's priority order (§41) and timeline (§42), sliced
into tracer bullets. Order **confirmed by the owner 2026-09-27**. Each
position gets its own spec before it is built.*

## How to work

**Strict build order.** Work the Build order table top to bottom, one unchecked position at a time.
Never start the next position before the current one meets its acceptance criteria. Never batch
several positions before testing.

**The tracer-bullet unit here is a full-stack capability slice:** one user capability, end to end,
through every layer it needs:

1. Migration (`supabase/migrations/`)
2. RLS policies, plus DB functions/constraints/triggers for anything rule-bearing (rules 1, 3, 5, 7)
3. Data layer (typed queries against generated DB types)
4. Business logic (pure, unit-testable)
5. Server action or route handler (Zod-validated input; never trusts client price/availability)
6. UI built from `ui-tokens.md` / `ui-rules.md`, in **English and Arabic (RTL)**, checked at
   360 / 390 / 430px first, then desktop

Each layer has tests. Risky paths are tests-first (see `code-standards.md`). A slice that doesn't need
a layer says so in its spec, not silently.

**Each position adds its own write path.** Its RLS insert/update/delete policies and grants live in
that position's migration. No position inherits write access a slice didn't earn.

**Too big for one slice?** Split into lettered positions (`04a`, `04b`, ...), each complete and tested.

**Deadline pressure:** launch is **October 21, 2026** (moved from October 7 on 2026-10-07). If it is
at risk, cut P2, then P1, never P0 reliability (brief §41). Owner's P1 cut order: **09 Comparison**
first, then **08b Verified badge** (both deferred to after launch, not dropped). The agency pages (08a) are built before 09 (spec 0006).

### Cadence per position

1. Read the position's spec. None exists → write one first (`/architect`), from the brief sections listed.
2. Read only the context docs that position needs.
3. Implement as one slice, tests-first on the risky paths.
4. Add the position's own write path / policy grants.
5. Run the gate checks if the position ends at a gate.
6. Update `progress-tracker.md`: done, decisions made, blockers hit.
7. Blocked by a rule that never bends or an open question → stop and ask.

A row is checked only when its spec's acceptance criteria are met, not when the code compiles.

## Build order

| # | Position (one capability, end to end) | Brief | Pri | Spec | Status |
|---|---|---|---|---|---|
| 00 | Scaffold: tooling, local Supabase, CI, lint-enforced doors, design tokens + brand config, en/ar RTL routing, PostHog analytics/replay/logs basics, placeholder page, Vercel previews | §26–29, §42 d1–2 | P0 | [0001](../docs/specs/0001-project-scaffold.md) | ✅ 2026-09-27 ([PR #1](https://github.com/Moaz-Allam/Jawla/pull/1), G0 passed) |
| 01 | Staff auth: admin + agency login (temporary passwords), roles, role-gated admin and portal shells, minimal agencies (create/rename/disable), audit-log table + trigger pattern | §23, §24, §25, §35, §36 | P0 | [0002](../docs/specs/0002-staff-auth-roles-audit/index.md) | ✅ 2026-10-08 ([PR #2](https://github.com/Moaz-Allam/Jawla/pull/2); reviews in `docs/reviews/`; G1 agenda in tracker) |
| 02a | Trips: admin creates a trip with media (Supabase Storage + Next.js images, MP4 ≤25 MB), previews, publishes → public trip page `/trips/[slug]` (gallery + viewer, placeholders) with SEO basics; one migration for all of 02 | §6, §24, §33, §34 | P0 | [0003](../docs/specs/0003-trips-media-publishing/index.md) | ✅ 2026-10-09 ([PR #3](https://github.com/Moaz-Allam/Jawla/pull/3); reviews in `docs/reviews/`; migration on the cloud) |
| 02b | Private contacts (portal card) (the agency profile editor and the trip page agency block moved to 08a, spec 0006), AI summary button (OpenRouter), JSON-LD (sitemap/robots and the destinations admin moved to 06a, spec 0005). Can slip past 03 if time runs short | §7, §24, §34 | P1 | [0003](../docs/specs/0003-trips-media-publishing/index.md) | ☐ |
| 03 | Departures + live inventory: admin creates departures (Cairo time), sets allocation → trip page shows dates and live seats | §10, §24 | P0 | [0004](../docs/specs/0004-departures-holds-payment/index.md) (one spec for 03 to 05, slice 03) | ✅ 2026-10-09 ([PR #4](https://github.com/Moaz-Allam/Jawla/pull/4); migration and `api` exposure on the cloud) |
| 04 | Checkout hold: departure + adults and children (optional child price per trip) → Turnstile + rate limit (Postgres) → atomic 10-min hold → traveler details → booking `CHECKOUT_HOLD`; expiry releases seats | §12–15; tests 1–3 | P0 | [0004](../docs/specs/0004-departures-holds-payment/index.md) (slice 04) || Built 2026-10-10 ([PR #5](https://github.com/Moaz-Allam/Jawla/pull/5), CI green; migration and Vercel env on the cloud) |
| 05 | Payment + confirmation: XPay adapter (test mode, signed webhooks, idempotency) → `PAID` → `CONFIRMED`; late payment confirms if seats are free, else full refund; failure allows a retry while the hold lasts, seats return at expiry; confirmation page + email; recheck every 10 min (pg_cron + pg_net) | §16, §17, §21; test 4 | P0 | [0004](../docs/specs/0004-departures-holds-payment/index.md) (slice 05) | ✅ 2026-10-12 ([PR #9](https://github.com/Moaz-Allam/Jawla/pull/9), CI green; migration on the cloud; spec 0004 Accepted). Production takes payments after the owner steps S1 and S6 |
| 06a | Discovery core: home page, trip listing with search (title, destination, agency, summary), filters (destination, price, duration), sort, destination pages, featured trips, admin hero and destination images, agency title and partner agencies row, sitemap and robots, destinations admin | §4, §5, §34 | P0/P1 | [0005](../docs/specs/0005-discovery-pages-and-currency/index.md) (slice 06a) | ✅ 2026-10-14 ([PR #11](https://github.com/Moaz-Allam/Jawla/pull/11), CI green, verified and reviewed; two migrations on the cloud). Owner steps S15 content (hero and destination images, featured trips, agency titles) |
| 06b | Display currency: USD, EUR, GBP estimates under the EGP price from a free daily feed, hourly refresh job (owner addition beyond brief §40; EGP stays the charged currency). Can slip without touching 06a | owner 2026-10-12 | — | [0005](../docs/specs/0005-discovery-pages-and-currency/index.md) (slice 06b) | ☐ |
| 07 | Agency portal: dashboard, own trips, inventory increase / decrease-with-floor, own bookings | §11, §23; tests 5–6 | P1 | — | ☐ |
| 08a | Agency pages: public listing `/agencies` and profile `/agencies/<slug>` (logo, about, area, years operating, photos and videos, the agency's trips), admin profile editor and agency media manager (moved in from 02b: spec 0003 AC-18 and AC-21), links from the home row, trip page, footer, and header (from 640px). **Ahead of 09** | §7, §34 | P1 | [0006](../docs/specs/0006-agency-pages/index.md) (slice 08a) | ☐ |
| 08b | Agency verification: admin records (status, notes, configurable requirement items, private documents), "Verified Provider" mark on the agency page, cards, trip page, trip cards, and home row; Suspended also disables the agency. Cut first after 09 | §8 | P1 | [0006](../docs/specs/0006-agency-pages/index.md) (slice 08b) | ☐ |
| 09 | Comparison: select up to 3; desktop table, mobile swipe cards | §9, §32; test 10 | P1 | — | ☐ |
| 10 | Booking access + cancellation/refund (customer, agency, admin); refund status | §15, §19; tests 7–9 | P1 | — | **Deferred past launch** (owner 2026-10-09): admins refund manually in the XPay dashboard |
| 11 | Admin operations: booking search/filter, payments view, settlement records + manual "settled", internal notes | §18, §24, §39 | P1 | — | ☐ |
| 12 | Support WhatsApp buttons (prefilled); audit that every brief §38 event fires (each position adds its own events) | §22, §38 | P1 | — | ☐ |
| 13 | Launch: all 10 brief test scenarios on real devices, production deploy, freeze | §42–44 | — | — | ☐ |

P2 (reviews, advanced SEO, extra filters, animations, cosmetics) is not scheduled; brief §41.

## Target schedule (owner 2026-10-09)

Ideal: **3 days** from 2026-10-10. It is a target, not a limit: the owner executes and takes what it
takes. Everything above stays in scope except 10. Order inside a day is the order to work in; spill
over moves to the next day rather than skipping a gate.

| Day | Work | Owner steps that day |
|---|---|---|
| 1 | Merge 02a (CI green, migration on the cloud). `/architect` spec 0004 for 03 + 04 + 05 (one spec, tests first on holds, inventory, pricing, webhooks). Build 03 | S1 XPay test account and keys, S5 domain, S6 Resend, S10 Turnstile, S7 WhatsApp number; ask XPay Q24 |
| 2 | Build 04 and 05 on XPay test mode (holds, checkout, payment, confirmation page and email). **Gate G1** (fresh security review of auth, RLS, holds, payment webhooks) | Answer Q7 and Q22 if they come up in the spec |
| 3 | 06 discovery, 08a agency pages (spec 0006), 07 agency portal, 11 admin operations, 12 WhatsApp and analytics audit, then 02b, 08b, 09. **Gate G2** after 12; then 13 launch prep | Recruit agencies, real trips and photos (G3) |

Realistic pace so far: one position (spec, migration, tests, UI, review) takes about a working day,
so day 3 holds more than a day of work; expect it to spill. The money paths (03 to 05) keep full
rigor; everything after G1 can be thinner.

## Gates

| Gate | After | Checks |
|---|---|---|
| G0 | 00 | All spec 0001 acceptance criteria pass on a clean clone; CI green; staging URL serves the placeholder |
| G1 | 05 | P0 booking journey works end to end on a 390px phone in English and Arabic; brief tests 1–4 pass (automated); Sentry capturing staging errors; uptime alert live; **independent security review** (fresh reviewer, not the building session) of auth, RLS, holds, payment callback |
| G2 | 12 | Brief tests 5–10 pass; second independent review covering agency portal, cancellation/refund, booking access; **admins must sign in with authenticator-app two-step login** (spec 0002 follow-up) |
| G3 | 13 | Brief §44 launch criteria met with a real trip, real departure, real EGP payment. **Before real data enters:** wipe the production DB of all pre-launch test data and re-apply migrations cleanly; load real agencies/trips/departures; create `jawla-staging` and point the Vercel Preview env's Supabase vars at it (previews must never touch real bookings); recheck the free-plan limits (Vercel Hobby terms, Supabase 7-day pause, no backups) |

## Parallel tracks (non-code)

Run alongside the build; each blocks only the positions listed.

| Track | Owner | Blocks |
|---|---|---|
| Payment provider contract + legal structure for EGP | Owner | 05 (fallback path lets the build proceed) |
| Recruit agencies; collect trip content, real photos/videos, departures | Owner/team | 13 (real data at launch) |
| Final logo (name decided 2026-10-10: Leal, `leal.world`) | Owner | Nothing (placeholder is config) |
| Arabic UI copy review by a native speaker | Owner | 13 (launch quality) |
| Agency verification requirements (legal research) | Owner | 08 field list (fields are configurable) |
| WhatsApp Business number | Owner | 12 |
