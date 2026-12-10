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

**Deadline pressure:** launch was **October 21, 2026** (moved from October 7 on 2026-10-07) and passed;
**the new launch date is November 28, 2026** (owner, 2026-11-20, Q26 closed). Target schedule 4: 11 admin
operations by 11-23, 12 WhatsApp and analytics audit by 11-24, gate G2 on 11-25, 13 launch prep and gate G3
by 11-27, launch 11-28. XPay test mode verified end to end (owner step) is a launch condition. The owner's target of 2026-11-10 (**06b, 08a, 07, and 09 done by
2026-11-16**, schedule 2 below) was **missed**: only 06b landed (2026-11-10). **Target schedule 3 (owner
2026-11-19): 08a by 2026-11-20, 07 by 2026-11-22, 09 by 2026-11-24**; 08b stays after 09. If the old
rule is still needed: if launch is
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
| 02b | ~~Private contacts (portal card)~~ (moved to 07, spec 0007) (the agency profile editor and the trip page agency block moved to 08a, spec 0006), AI summary button (OpenRouter), ~~JSON-LD~~ (moved to 15, spec 0018; sitemap/robots and the destinations admin moved to 06a, spec 0005). Can slip past 03 if time runs short | §7, §24, §34 | P1 | [0003](../docs/specs/0003-trips-media-publishing/index.md) | ☐ |
| 03 | Departures + live inventory: admin creates departures (Cairo time), sets allocation → trip page shows dates and live seats | §10, §24 | P0 | [0004](../docs/specs/0004-departures-holds-payment/index.md) (one spec for 03 to 05, slice 03) | ✅ 2026-10-09 ([PR #4](https://github.com/Moaz-Allam/Jawla/pull/4); migration and `api` exposure on the cloud) |
| 04 | Checkout hold: departure + adults and children (optional child price per trip) → Turnstile + rate limit (Postgres) → atomic 10-min hold → traveler details → booking `CHECKOUT_HOLD`; expiry releases seats | §12–15; tests 1–3 | P0 | [0004](../docs/specs/0004-departures-holds-payment/index.md) (slice 04) || Built 2026-10-10 ([PR #5](https://github.com/Moaz-Allam/Jawla/pull/5), CI green; migration and Vercel env on the cloud) |
| 05 | Payment + confirmation: XPay adapter (test mode, signed webhooks, idempotency) → `PAID` → `CONFIRMED`; late payment confirms if seats are free, else full refund; failure allows a retry while the hold lasts, seats return at expiry; confirmation page + email; recheck every 10 min (pg_cron + pg_net) | §16, §17, §21; test 4 | P0 | [0004](../docs/specs/0004-departures-holds-payment/index.md) (slice 05) | ✅ 2026-10-12 ([PR #9](https://github.com/Moaz-Allam/Jawla/pull/9), CI green; migration on the cloud; spec 0004 Accepted). Production takes payments after the owner steps S1 and S6 |
| 06a | Discovery core: home page, trip listing with search (title, destination, agency, summary), filters (destination, price, duration), sort, destination pages, featured trips, admin hero and destination images, agency title and partner agencies row, sitemap and robots, destinations admin | §4, §5, §34 | P0/P1 | [0005](../docs/specs/0005-discovery-pages-and-currency/index.md) (slice 06a) | ✅ 2026-10-14 ([PR #11](https://github.com/Moaz-Allam/Jawla/pull/11), CI green, verified and reviewed; two migrations on the cloud). Owner steps S15 content (hero and destination images, featured trips, agency titles) |
| 06b | Display currency: USD, EUR, GBP estimates under the EGP price from a free daily feed, hourly refresh job (owner addition beyond brief §40; EGP stays the charged currency). Can slip without touching 06a | owner 2026-10-12 | — | [0005](../docs/specs/0005-discovery-pages-and-currency/index.md) (slice 06b) | ✅ 2026-11-10 ([PR #14](https://github.com/Moaz-Allam/Jawla/pull/14), local merge gate while GitHub Actions is down; migration on the cloud). Owner step S15: Vault secret `fx_refresh_url`, without it no estimates show |
| 07 | Agency portal: dashboard, own trips, departures with live seats, inventory increase / decrease-with-floor, own bookings (lead name and phone until 7 days after departure), read only profile and contacts card (moved in from 02b) | §11, §23; tests 5–6 | P1 | [0007](../docs/specs/0007-agency-portal/index.md) | ✅ 2026-11-19 ([PR #17](https://github.com/Moaz-Allam/Jawla/pull/17), CI green, fresh slice and security reviews in `docs/reviews/`; migration `agency_portal` on the cloud), three days ahead of the 2026-11-22 target |
| 08a | Agency pages: public listing `/agencies` and profile `/agencies/<slug>` (logo, about, area, years operating, photos and videos, the agency's trips), admin profile editor and agency media manager (moved in from 02b: spec 0003 AC-18 and AC-21), links from the home row, trip page, footer, and header (from 640px). **Ahead of 09** | §7, §34 | P1 | [0006](../docs/specs/0006-agency-pages/index.md) (slice 08a) | ✅ 2026-11-19 ([PR #16](https://github.com/Moaz-Allam/Jawla/pull/16), CI green, fresh slice and security reviews in `docs/reviews/`; migrations `agency_media` and `agency_contact_rule_names` on the cloud). Owner steps: agency profiles, logos, photos |
| 08b | Agency verification: admin records (status, notes, configurable requirement items, private documents), "Verified Provider" mark on the agency page, cards, trip page, trip cards, and home row; Suspended also disables the agency. Cut first after 09 | §8 | P1 | [0006](../docs/specs/0006-agency-pages/index.md) (slice 08b) | ✅ 2026-11-20 (PR #21; wording approval is the launch gate) |
| 09 | Comparison: pick up to 3 (card and trip page toggles, browser storage, compare bar; a fourth replaces the oldest); `/compare?trips=` factual table, desktop side by side, phone swipe with sticky labels; no migration | §9, §32; test 10 | P1 | [0008](../docs/specs/0008-trip-comparison/index.md) | ✅ 2026-11-19 ([PR #20](https://github.com/Moaz-Allam/Jawla/pull/20), CI green, fresh slice and security reviews in `docs/reviews/`; no migration), five days ahead of the 2026-11-24 target |
| 10 | Booking access + cancellation/refund (customer, agency, admin); refund status | §15, §19; tests 7–9 | P1 | — | **Deferred past launch** (owner 2026-10-09): admins refund manually in the XPay dashboard |
| 11 | Admin operations: booking search and detail, payments view by status, settlement records (one per confirmed booking, eligible 24h before departure, manual "settled" with a payout reference), append only notes, admin cancel with refund by policy, `COMPLETED` by a database job; one slice, one migration | §18, §19, §24, §39 | P1 | [0009](../docs/specs/0009-admin-operations/index.md) | ✅ 2026-11-29 ([PR #23](https://github.com/Moaz-Allam/Jawla/pull/23), CI green, fresh slice and security reviews in `docs/reviews/`; migration `admin_operations` on the cloud) |
| 12 | Support WhatsApp buttons (prefilled); audit that every brief §38 event fires (each position adds its own events) | §22, §38 | P1 | [0010](../docs/specs/0010-support-links-analytics-audit.md) | ✅ 2026-11-29 ([PR #24](https://github.com/Moaz-Allam/Jawla/pull/24), CI green; no migration). AC-7 live PostHog check passed 2026-12-05 |
| 14 | Tourist accounts: optional passwordless sign in (email code or link), My bookings at `/bookings` matched by confirmed email, view only booking access, staff split. Owner addition beyond brief §40 (2026-11-29). **Built after gate G2, before 13** (owner 2026-11-30), own fresh security review | owner 2026-11-29 | P1 | [0012](../docs/specs/0012-tourist-accounts.md) | ✅ 2026-12-06 ([PR #33](https://github.com/Moaz-Allam/Jawla/pull/33), CI green, fresh slice and security reviews in `docs/reviews/2026-12-06-0012-*.md`; migration `tourist_accounts` on the cloud with the merge, after the owner's Auth settings, tracker S18). After merge: "Require current password" on |
| 14b | Account menu, `/sign-in` page, Settings (`/account`: email language, saved currency, sign out everywhere, delete account), currency window with 31 currencies. Owner design request beyond brief §40 (2026-12-06), **before G3 and launch** | owner 2026-12-06 | P1 | [0016](../docs/specs/0016-account-menu-settings-currency-window.md) | ✅ merged 2026-12-06 (PR #34, CI green, after fresh slice and security reviews); migration `account_settings` on the cloud project |
| 13 | Launch: all 10 brief test scenarios on real devices, production deploy, freeze. **Launch date 2026-12-06** (owner 2026-12-05; "launch today regardless", 2026-12-06) | §42–44 | — | [0017](../docs/specs/0017-launch.md) | 🚧 code merged 2026-12-06 (PR #35: console fix, `docs/launch-checklist.md`, G3 scripts `scripts/g3/`); G3 wipe done on production 2026-12-06 13:07 UTC; live XPay, real listings, real payment open |

| 15 | SEO: search visibility after launch (structured data, Search Console and Bing, content for the destination and trip searches tourists make, speed, links). Owner request 2026-12-06, after launch; brief §34 covers only the basics (built at 02a/06a/08a), so this is the brief's P2 "more advanced SEO" brought forward. Research first, then a spec | owner 2026-12-06, §34, §41 | — | [0018](../docs/specs/0018-seo-search-visibility.md) | ✅ 15a merged 2026-12-06 (PR #36, CI green, after fresh slice and security reviews); migration `arabic_content` on the cloud project; 15b ("Book us on Leal" badge) not started |
| 16 | Customer feedback round (owner 2026-12-10): home hero without flowers, tagline under the logo, destinations after the hero as boxes, no seat counts on customer pages, gallery collage at the top of the trip page, light blue Reserve box, saved checkout details for signed in tourists, cancellation requests an admin confirms or declines. Brief §5, §22, §38 (manage or cancel booking) plus owner changes | owner 2026-12-10, §5, §22, §38 | — | [0019](../docs/specs/0019-customer-feedback-cancellation-requests.md) | ✅ merged 2026-12-10 (PR #40, after fresh reviews); migration `customer_requests` applied to the cloud project before the merge |

P2 (reviews, extra filters, animations, cosmetics) is not scheduled; brief §41. Advanced SEO moved to position 15 (owner 2026-12-06).

## Target schedule 3 (owner 2026-11-19): 08a, 07, 09 by 2026-11-24

Goal: positions **08a, 07, and 09** merged and live by **end of Tuesday 2026-11-24**. Same pace as
schedule 2 (two days for 08a, two for 07, one for 09 plus a buffer day), every day counted, starting
2026-11-19. Order unchanged: 08b, 11, 12, G2, and 13 come after 09, and the launch date is set after 09
lands (Q26). Specs are accepted (0006 slice 08a, 0007, 0008), so no `/architect` time is needed.

| Day | Date | Work | Owner steps that day |
|---|---|---|---|
| 1 | Thu 11-19 | Docs sync PR (this schedule). **08a** first half: RLS tests first, migration (profile columns, `agency_media`, text checks), data layer, actions, admin profile editor and agency media manager | S15 Vault secret `fx_refresh_url`; XPay test payment end to end; WhatsApp number in the Vercel Preview env |
| 2 | Fri 11-20 | **08a** second half: `PublicHeader` nav option, `/agencies`, `/agencies/<slug>`, links from home, trip page, footer, and header, sitemap; verify, review, merge | Agency logos, about text, photos for the demo agencies |
| 3 | Sat 11-21 | **07** first half: tests first (pgTAP `070` and `071`), migration with the five `api` functions and the guard change, data layer, seat action | Create a real test agency login (`db:seed` is local only) |
| 4 | Sun 11-22 | **07** second half: portal frame, dashboard, trips and departures with the seat editor, bookings, profile; verify, fresh security review, merge | |
| 5 | Mon 11-23 | **09** comparison (spec 0008, no migration): store, toggles, bar, `/compare`, row builder, phone table; verify, review | |
| 6 | Tue 11-24 | **09** merge. Buffer for any spill from days 1 to 5 | Look over the live site on a phone, English and Arabic |

**Risks:**
1. **GitHub Actions** failed to start on every run from 2026-11-07 to 2026-11-11, and merges rely on its
   remote checks (owner, 2026-11-19). If it stays down, merges wait on an owner decision.
2. **Local Docker only when really needed** (owner, 2026-11-19): the 08a and 07 migrations and their pgTAP
   tests need the local database; full pgTAP and end to end runs happen on GitHub.
3. **Owner content** (agency logos, text, photos; a real test agency login for 07) can lag; local demo data
   covers the checks.
4. **07 touches the access rules** (full rigor, a fresh security review before merge). If it spills, 09
   takes the buffer day; if 09 is at risk, it is cut first, then 08b (owner's cut order).

## Target schedule 2 (owner 2026-11-10): 06b, 08a, 07, 09 by 2026-11-16, superseded by schedule 3 above

**Outcome: missed.** 06b merged on day 1 (2026-11-10, PR #14). 08a, 07, and 09 were not started, and no
position work happened from 2026-11-11 to 2026-11-19 (only a footer push on 11-11). Replaced by target
schedule 3 (above). Risk 1's local merge gate is replaced by the remote GitHub checks (owner, 2026-11-19).

Goal: positions **06b, 08a, 07, and 09** merged and live by **end of Monday 2026-11-16** (6 days from
2026-11-10). **08b (Verified Provider) moves after 09**: the owner wants comparison first, and 08b also
waits on the legal wording of the mark (Q22). If a day slips, 06b is the next thing to drop (it can slip
without touching 06a), then 09 is cut as before; 08b only starts after 09 or if a day finishes early.
Specs for all of these are accepted (0005 slice 06b, 0006 slice 08a, 0007, 0008), so no `/architect`
time is needed; the pace assumption is one position per working day (spec writing no longer counts).

| Day | Date | Work | Owner steps that day |
|---|---|---|---|
| 0 | Tue 11-10 | Unblock: fix GitHub Actions (every run ends `startup_failure`; check billing), commit the docs (specs 0007 to 0009, build plan, tracker) through PR #12, XPay test payment end to end (one real test payment, webhook, confirmation email), start local Docker so the end to end suite can run | Actions billing; XPay test payment; add the WhatsApp number to the Vercel Preview env |
| 1 | Wed 11-11 | **06b** display currency (spec 0005 tasks for 06b: migration `fx_rates`, hourly job, `/api/cron/refresh-rates`, header picker, estimates under EGP prices). Verify, review, merge | After the merge: Supabase Vault secret `fx_refresh_url` (S15); then upload hero and destination images, flag featured trips, enter agency titles (S15 content) |
| 2 | Thu 11-12 | **08a** build, first half: migration (profile columns, `agency_media`, text checks), admin profile editor and media manager, `PublicHeader` nav option | Agency logos, about text, photos for the demo agencies |
| 3 | Fri 11-13 | **08a** second half: `/agencies` listing, `/agencies/<slug>` profile, links from home, trip page, footer, and header; sitemap; verify, review, merge | |
| 4 | Sat 11-14 | **07** agency portal, first half: tests first (pgTAP `070` and `071`), migration with the five `api` functions and the guard change, data layer, seat action | Create a real test agency login (`db:seed` is local only) |
| 5 | Sun 11-15 | **07** second half: portal frame, dashboard, trips and departures with the seat editor, bookings, profile; verify, security review (tourist name and phone, `agency_contacts` change), merge | |
| 6 | Mon 11-16 | **09** comparison (spec 0008, no migration): store, toggles, bar, `/compare`, row builder, phone table; verify, review, merge. Buffer for any spill from days 1 to 5 | Look over the live site on a phone, English and Arabic |

**After 09 (not in this window):** 08b verified mark (done 2026-11-20), then 11 admin operations (spec
0009), then 12 WhatsApp and analytics audit, gate G2, 13 launch prep and gate G3. Launch November 28, 2026
(target schedule 4 above).

**Risks that can break this schedule:**
1. **GitHub Actions is down**, so nothing is tested on GitHub. Until fixed, every merge needs the full local
   run (typecheck, lint, RTL lint, format, unit, `test:db`, `test:e2e -- --workers=2`) with Docker running.
2. **XPay is unverified end to end** and the marketplace question (Q24) has no answer; neither blocks 06b,
   08a, 07, or 09, but both block real payments.
3. **Docker or the local database not starting** blocks pgTAP and end to end runs (day 0 starts it).
4. **Owner content steps** (images, agency text, logins) are needed for 08a and 07 to be checked with real
   looking data; the agent can use local demo data when they are late.
5. **One position per day is the pace seen so far**, and 07 touches the access rules (full rigor, a fresh
   security review before merge); if it takes two days, 09 moves to day 7 or is cut.

## Target schedule (owner 2026-10-09), superseded by the schedule above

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
| G2 | 12 | Brief tests 5–10 pass; second independent review covering agency portal, cancellation/refund, booking access; **admins must sign in with authenticator-app two-step login** (spec 0002 follow-up; [spec 0011](../docs/specs/0011-admin-two-step-login.md): ✅ 2026-11-30, [PR #26](https://github.com/Moaz-Allam/Jawla/pull/26), migration `admin_two_step` on the cloud). **Status 2026-11-30:** brief tests 5–10 evidence and the second review ([PR #28](https://github.com/Moaz-Allam/Jawla/pull/28), `docs/reviews/2026-11-30-g2-*`) done. **✅ G2 passed 2026-12-05** after spec 0010 AC-7 (all 11 events seen from leal.world, funnel saved, client IPs discarded) |
| G3 | 13 | Brief §44 launch criteria met with a real trip, real departure, real EGP payment. **Before real data enters:** wipe the production DB of all pre-launch test data and re-apply migrations cleanly; load real agencies/trips/departures. ~~Create `jawla-staging`~~ and ~~paid plans~~: dropped by the owner 2026-12-06 (the current project is production; previews keep using it with XPay test keys; Vercel stays on Hobby, risk accepted). Tourist accounts go too: only the admin login and its authenticator stay (owner 2026-12-06, replacing 2026-11-30's keep); run as `scripts/g3/` (spec 0017 AC-8), not a reset to the migrations, which would remove the admin |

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
