# Progress tracker

*Read at session start, update at session end. The decision log outranks general rules (precedence #2
in `project-overview.md` §6).*

## Current state

- **2026-09-26:** Bootstrap complete for docs: `AGENTS.md`, `CLAUDE.md`, `context/` (overview,
  architecture, code-standards, build-plan, progress-tracker, ui-tokens/rules/registry), spec 0001,
  brief imported to `docs/brief/`. No application code, no commits, no git remote.
- **Launch:** ~~October 7, 2026~~ → ~~October 21, 2026~~ (owner, 2026-10-07; passed) → **November 28,
  2026** (owner, 2026-11-20). Needs 11, 12, G2, 13, and XPay test mode verified end to end.
- **2026-09-27:** Owner ran the Sentry and PostHog wizards in the repo (npm, JS config files, root `app/`). Claude fixed the duplicated `next.config.js`, made Sentry PII-safe with DSN from env, merged Sentry into `instrumentation-client.ts` and `app/global-error.tsx`, fixed `.gitignore` (node_modules, `.env.example`), installed `posthog-js` 1.434.15. Build not yet verified: TypeScript/tsconfig come with position 00.
- **2026-09-27:** Added pinned `next` 16.3.6, `react`/`react-dom` 19.3.0, `typescript` 6.0.3, `@types/*` (npm) + dev/build/start scripts; Next auto-created `tsconfig.json`. Verified in dev: `/sentry-example-page` browser + API errors reach Sentry through the `/monitoring` tunnel (all 200); PostHog pageview + replay sent. Sentry MCP connector only sees an empty org `jawla-0q` (stray; delete it and reconnect the connector to `jawla-i1` so Claude can read issues).
- **2026-09-27:** Owner connected GitHub ↔ Vercel ↔ Sentry ↔ PostHog ↔ Supabase and pulled env locally. First commit `8f999a6` pushed to `Moaz-Allam/Jawla` `main` (on top of GitHub's LICENSE commit; repo is **MIT-licensed**, owner to confirm that's intended). Vercel production build **Ready**, Sentry source maps uploaded. Functions currently in `iad1`, must move to `fra1`.
- **2026-09-27:** Position 00 built on `pos/00-scaffold`: safety layer (env deny rules, guard hook,
  format hook, slice/security reviewer agents), `src/` + strict TS, ESLint 9/Prettier/Vitest, local
  Supabase (ports 553xx) + pgTAP RLS meta-test, Supabase clients + `proxy.ts` session refresh,
  payment seam + fake provider, rule-4 lint rules with tests, tokens in `@theme`, Inter + Cairo,
  EN/AR RTL routing via next-intl, PostHog proxy + masked replay + OTel server logs, PII scrubbing,
  husky/lint-staged, CI workflow, Playwright smoke at 390px, `vercel.json` → `fra1`.
- **2026-09-27:** PR [#1](https://github.com/Moaz-Allam/Jawla/pull/1) open. Fresh-context review: 0 critical,
  4 major fixed with tests. GitHub CI green on a clean runner (checks, pgTAP, e2e); Vercel preview
  deployed. Supabase + Vercel CLIs linked; Supabase connector sees the Jawla org; Vercel connector
  still 403 on the personal scope (CLI works).
- **2026-09-27:** PR #1 squash-merged to `main` (`c2431a5`); **gate G0 passed** (CI green on a clean
  runner). Position 00 done.
- **2026-09-27 → 2026-10-07:** no build work (10 days). Original launch day reached with only 00 done.
- **2026-10-07:** Status review. Supabase prod had **auto-paused** (Free, 7 days idle); restored.
  Vercel: last deploy 2026-09-27, prod `jawla-coral.vercel.app` 200 on `/` and `/ar`, no 5xx. Sentry:
  0 prod events (no traffic); 2 wizard test issues resolved. PostHog connector reads the wrong
  project (S9). Local: Docker stack healthy after disabling local analytics (vector restart loop);
  typecheck/lint/unit (89)/pgTAP pass. `npm audit fix`: prod deps 0 vulnerabilities (sharp 0.35.5,
  source-map-js 1.2.2); dev-only `braces` ≤3.0.3 via eslint-config-next has no upstream fix.
  Re-planned: launch Oct 21, paid plans at G3, Q20 = English-only content.
- **2026-10-07:** Position 01 built on `pos/01-staff-auth` (spec 0002, all 13 build tasks): migration
  `staff_auth` (agencies, staff_members, audit_log, private RLS helpers, guard triggers, generic
  audit trigger), sign in (EN/AR), role router, access disabled, forced/voluntary password change,
  admin agencies/staff/audit pages, agency portal shell with own profile, `db:seed`, `admin:create`,
  e2e wrapper. Local: pgTAP 94/94, unit 141/141, e2e 10/10, typecheck/lint/lint:rtl clean, Supabase
  advisors clean (one expected unused index). Verified in the browser: create agency → login → forced
  change → Arabic portal; disable → banned (`user_banned`) with one audit entry.
- **2026-10-08:** Fresh-context `security-reviewer` and `slice-reviewer` ran on PR #2; findings fixed
  (database-enforced password mark, AC-9 retry, audit crash, pre-hydration form submits, AC-18 guard
  test) or moved to the G1 agenda (`docs/reviews/2026-10-08-*`). Both migrations applied to the
  cloud project (advisors: no database findings). CI green. **PR #2 squash-merged to `main`
  (`8113194`). Position 01 done.**
- **2026-10-08:** Spec 0003 (position 02: trips, media, public trip page) written with `/architect`,
  cross checked in a fresh context (3 high findings fixed: default grants, publish timestamps, media
  row updates), **accepted by the owner**. Q11 resolved. Position 02 split into **02a** (sell a trip:
  migration for all of 02, admin trips + media, public page) and **02b** (agency profile + contacts,
  AI summary, JSON-LD + sitemap, destinations admin; can slip past 03).
- **2026-10-08:** Position 02a built on `pos/02a-trips` (spec 0003 tasks 1 to 9, not committed):
  migration `trips_catalog` (all of position 02's schema, bucket, guards, audit rule), public client,
  image config, trip logic, loaders and actions, admin trips list / create / editor / media manager /
  publishing / preview, the public trip page (EN + AR, phone + desktop, gallery viewer), audit page
  for the new entities. Local: pgTAP 247/247 (incl. a two session media race), unit 255/255, e2e
  13/13, typecheck/lint/lint:rtl/format clean, Supabase advisors clean. Verified in the browser:
  create → fields → photo (PNG 3000px → 2400px JPEG) and MP4 video with poster → publish → EN/AR
  pages → unpublish 404 → draft delete removes files; HEIC refused before upload. **The migration is
  not applied to the cloud project yet.**
- **2026-10-09:** Fresh context reviews of 02a on Sonnet (`docs/reviews/2026-10-09-position-02a-*`,
  `docs/reviews/2026-10-08-pos-02a-trips.md`): CI database job blocker (no Storage tables) fixed; media
  cleanup bug (a replayed `addTripMedia` could delete a live photo) fixed; gallery focus return
  fixed; jsonb element shapes checked in the database; uploads folder scoped and never replaced;
  anti framing headers. pgTAP 254/254, unit 258/258, e2e 13/13. Owner decided the rest of the plan
  (decision log, 2026-10-09) and the provider switch to **XPay**.
- **2026-10-09:** Spec 0004 (positions 03 + 04 + 05: departures, checkout hold, XPay payment) written
  with `/architect` (`docs/specs/0004-departures-holds-payment/`), XPay's API checked in its docs
  (Stripe like checkout sessions, `XPay-Signature` HMAC webhooks, refunds, idempotency keys), cross
  checked on a different model (13 completeness gaps, 13 soundness issues, all fixed), **accepted by
  the owner**. 36 acceptance criteria, 20 tasks in three slices with one migration each.
- **2026-10-09:** Migration `trips_catalog` applied to the cloud project (`supabase db push`, dry run
  first; advisors: no database findings, only the known leaked password warning and unused index
  notes on the new tables). CI green on a clean runner. **PR #3 squash-merged to `main`
  (`2f27e52`). Position 02a done.**
- **2026-10-09:** Position 03 (spec 0004 slice 03) built on `pos/03-departures`: migration
  `departures` (departures table, trip child price, guard, Cairo time conversion, the new exposed
  `api` schema with `trip_departures` and `admin_trip_departures`), admin Departures panel (add several
  dates, edit seats and time, cancel), child price fields, public Dates section (chips with real
  seats, adult and child steppers, live total), departures on the audit page. pgTAP 329/329 (new 005
  and 030), unit 285/285, e2e 14/14, typecheck/lint/lint:rtl/format clean. Checked in the browser at
  375px (English and Arabic) and 1280px. Owner decision mid build: definer functions go in an `api`
  schema (spec 0004 updated in place).
- **2026-10-09:** The Supabase CLI had been signed in to another account (403 on push); owner signed it
  back in to Jawla. Migration `departures` applied to the cloud project (dry run first; advisors: only
  the known leaked password warning). Owner exposed `api` in the cloud Data API settings; probes
  confirmed `api` serves `trip_departures` to anon, refuses `admin_trip_departures` and the departures
  table, and `private` stays unexposed. CI green. **PR #4 squash-merged to `main` (`8c68e44`). Position
  03 done.**
- **2026-10-10:** Position 04 (spec 0004 slice 04, tasks 7 to 12) built on `pos/04-checkout-hold`, not
  committed: skills reviewed (Resend vendored markdown only, Turnstile's Next.js reference only,
  PostHog's declined; AGENTS.md updated), migration `checkout_holds` (bookings as holds, travelers,
  rate limits, the real seat counter, `api.checkout_create_hold` / `checkout_save_details` /
  `checkout_cancel_hold` / `consume_rate_limit`, the booking guard, the daily purge on pg_cron), server
  pieces (HMAC tokens, address hash with IPv6 /64, Turnstile siteverify, rate limit, loader, actions,
  Sentry token scrubbing), Reserve Now with the managed Turnstile widget, the checkout page (countdown,
  summary, fees, policy, details form, cancel, expired), the admin departure bookings page.
  pgTAP 456/456 (new 040 and the 041 races), unit 352/352, e2e 15/15 (with 2 workers; 4 local workers
  timed out under load), typecheck/lint/lint:rtl/format clean, `db lint` clean for the new functions.
  Checked in the browser at 375px in English and Arabic: hold, field errors, save, cancel, expiry,
  sold out refusal, 404 without the cookie, `noindex`, admin page with "Expired" and masked contacts.
- **2026-10-10:** PR [#5](https://github.com/Moaz-Allam/Jawla/pull/5) open, CI green on a clean runner.
  Owner signed the Supabase CLI back in to Jawla and added `APP_HMAC_SECRET` and the Turnstile keys in
  Vercel (Production and Preview), then redeployed. Migration `checkout_holds` applied to the cloud
  project (dry run first; pg_cron installed). Advisors: nothing new (expected `rate_limits` without a
  policy, the known `api` definer notes from 03, the leaked password warning, unused indexes on empty
  tables). Anonymous probes: `bookings`, `booking_travelers`, `rate_limits`, and the three reachable
  checkout functions refused; `api.trip_departures` still public.
- **2026-10-10:** PR #5 merged. Slice 05 started on `pos/05-payment` (not committed). Task 13 done:
  migration `payments` (payments, refunds, payment_events, guards, the nine `api` payment functions,
  purge skipping money in motion, `pg_net` + `reconcile_tick` every 10 minutes), applied locally;
  pgTAP 573/573 (new 050, 051 race), `db lint` clean for new functions, types regenerated. Not on the
  cloud project. XPay docs re-checked (2026-10-10), differences the adapter (task 14) must follow:
  email goes in `customerDetails.email`; session `status` is `open | complete | expired` and
  `paymentStatus` `paid | unpaid`; amount from nested `paymentIntent.amountReceived` (else
  `amountTotal`); refunds are listed by `chargeId` only (from the session's
  `paymentIntent.latestCharge.id`), refund statuses uppercase (`PENDING`, `SUCCEEDED`, `FAILED`...);
  event `created` is ISO, `data.object` is the session or charge; **XPay does retry webhooks** (test: 5
  tries over ~2.5 h; live: 13 over ~3 days, non-2xx or >30 s). Planned for tasks 14 to 19: fake
  provider speaks XPay's event shape with a public secret and a local only hosted page
  (`/api/payments/fake/<session>`: Pay, Pay without webhook, Fail, Cancel) state in `globalThis`;
  `appOrigin()` honours `LOCAL_APP_ORIGIN` off deployments so e2e (port 3100) gets correct return URLs.
- **2026-10-10:** Owner bought `leal.world`; app renamed Jawla → **Leal** across code and docs (tool
  names unchanged, decision log). Local Supabase logins become `admin@leal.local` / `agency@leal.local`
  at the next `npm run db:seed`; open checkout cookies from before the rename stop working (test data).
- **2026-10-11:** PR [#6](https://github.com/Moaz-Allam/Jawla/pull/6) (rename to Leal) squash-merged to `main`
  (`7202575`, CI green); `pos/05-payment` now sits on it with the slice 05 work uncommitted. Spec 0004
  `listRefunds` amended (decision log).
- **2026-10-11:** Vercel bot PRs [#7](https://github.com/Moaz-Allam/Jawla/pull/7) (Web Analytics,
  `@vercel/analytics` 2.0.1) and [#8](https://github.com/Moaz-Allam/Jawla/pull/8) (Speed Insights,
  `@vercel/speed-insights` 2.0.0) merged to `main` (`21dd46b`, CI green); owner keeps both (recorded in
  AGENTS.md). The production deploy of `21dd46b` failed with `git_info_fail` (Vercel could not read git
  info; no build ran, the alias stayed on the previous Ready deploy); redeployed with
  `vercel redeploy --target production`, Ready, `leal.world` and `jawla-coral.vercel.app` aliased.
  `pos/05-payment` fast forwarded to `21dd46b`. **Open:** the booking page URL carries `?token=` (link
  token); the analytics script may report the full URL, so task 17 adds a client wrapper with
  `beforeSend` that drops the query string, and the owner turns on Web Analytics and Speed Insights in
  the Vercel project if not on yet. Local note: this network's Fortinet firewall re-signs `leal.world`
  TLS (curl/node `UNTRUSTED_ROOT`); the Vercel certificates are fine.
- **2026-10-11:** Slice 05 tasks 14 to 20 built on `pos/05-payment` (not committed): payment seam
  (XPay adapter with fetch, idempotency keys, one retry, `XPay-Signature` with tolerance and mode, event
  reader; XPay shaped fake provider with a local hosted page `/api/payments/fake/<session>`), email door
  (Resend REST, `outbox` locally and in CI, four templates EN/AR), server flow (`payBooking`, settling
  `cancelReservation` and cancel URL, webhooks, status route with throttled lookups, recheck route,
  refunds after commit, `posthog-node` 5.54.1 server events, alerts), UI (Pay button, open payment
  panel, not completed notice, return page, booking page with Share and print, Vercel Analytics without
  query strings), admin departure page payments and refunds, audit filters for bookings, payments,
  refunds; docs (architecture, rules 8 to 11 in project-overview §4, code-standards, ui-registry,
  `.env.example`). XPay API re-read 2026-10-11 (objects, idempotency, event reference, retries).
  Checks: typecheck, lint, lint:rtl, format clean; unit 462/462; pgTAP 573/573 (040's audit count now
  scoped to its own bookings, so committed e2e data no longer breaks it locally); e2e 17/17 (new
  `payment.spec.ts`: full journey, Back from the payment page, replay, link token limits, outbox
  emails, admin row; Arabic brief test 4 and a late payment refunded). Checked in the browser pane on
  the e2e build: Pay without webhook → return page → server lookup after 5 s → booking page, EN and
  AR. Found and fixed: Next memoizes identical GET reads within one render, so the checkout page
  redirects after settling `?payment=cancelled` instead of reading again.
- **2026-10-11:** `/check review` on Sonnet (`docs/reviews/2026-10-11-pos-05-payment.md`): Changes
  requested, 0 blockers, 2 majors, both fixed. (1) A late payment returning without a webhook was
  bounced to "reservation expired": the status route, return page, checkout page, and booking page
  now never treat a hold as expired while a payment is open (`isOpenPayment`,
  `holdEndedWithoutPayment` in `src/lib/bookings/status.ts`); the checkout page says the seats are no
  longer held and keeps "Continue to payment". (2) A payment left `CREATED` by a crash locked the
  tourist out: settling now fails it as `provider_error` after 60 seconds, and the page shows the form
  again. New tests: status helpers, stale `CREATED` settle, and the e2e late payment now returns with
  "Pay without webhook" and waits for the server lookup. Unit 471/471, pgTAP 573/573, e2e 17/17. The
  7 minor findings and 6 nits stay open for a decision (see the review file).
- **2026-10-11:** All 7 review minors and 6 nits fixed (owner: "fix all of them"): failed booking
  link checks now block an address at 30 per 10 minutes (new `api.rate_limit_retry_after` peek, the
  page reads nothing once blocked); `checkout_start_payment` and `apply_payment_result` decide hold
  expiry with `clock_timestamp()` after their locks, and a late result counts its own seats back
  (pgTAP 052, three cases that fail on the old code); stuck or failed refunds alert once (marked with
  `last_error_at`) and the recheck summary lists only real changes; email retries skip while email is
  off, newest first, the ops column only when `OPS_EMAIL` is set; XPay readers accept case
  differences; a refunded duplicate payment now emails the tourist; `appOrigin()` throws on a
  deployment without its host; a production build must set `PAYMENT_PROVIDER`; the recheck adopts only
  an XPay refund for the whole captured amount; a failed `checkout_payment_failed` is logged; a second
  Pay in another tab goes to the open payment; Resend 409 is "sent" only for a used key, not one in
  flight. New tests: booking page access (both tokens, old token version, no contact columns, the
  limit), the status route, `appOrigin`, the duplicate notice; the ESLint rule test warms up once.
  The migration changed again locally (`db:reset`); applied to the cloud project 2026-10-12. Unit 500/500,
  pgTAP 582/582, e2e 17/17.
- **2026-10-11/12:** G1 security review (`docs/reviews/2026-10-11-g1-security-review.md`, Sonnet,
  fresh context, slices 04 and 05): 1 confirmed medium, 7 likely issues, 7 missing guardrails. All
  code side items fixed (owner: "Everything code side"). (1) The booking link token reached PostHog
  and Sentry inside replay Meta events: the email link is now `/bookings/<ref>/open?token=`, a route
  that checks it, sets the httpOnly view cookie `leal_bv_<ref>`, and redirects to the clean page (old
  `?token=` links go through it); `scrubRecordingEvent` also strips `href` in both recorders (tested).
  (2) `checkout_start_payment` now locks the departure before reading the clock (pgTAP 051 race case
  BK-PAYR05). (3) The recheck also looks up payments failed as `cancelled`. (4) A refund without
  `requested_at` uses `created_at` and always lists XPay's refunds first. (5) Refund events carry the
  amount; a partial or unknown `charge.refunded` / `refund.created` is not recorded and alerts. (6)
  The `?payment=cancelled` GET settles only with an HMAC `ct` bound to the payment (no CSRF expiry).
  (7) Failed link checks are keyed by address and reference, and a request with no token counts
  nothing (shared hotel addresses). Guardrails: full CSP plus `nosniff`, Permissions-Policy, HSTS
  (`src/lib/security/headers.ts`); `isDeployment()` treats any production build as a deployment unless
  `LEAL_LOCAL_RUN=1` (e2e wrapper, CI build); `__Host-` cookie prefix on deployments; XPay session URLs
  must be `https://` on `xpay.app` or a subdomain; a per address Pay limit (6 in 10 minutes). Item 7
  (client `analytics_id` as the server distinct id) accepted: it is a UUID and can only skew analytics.
  Unit 518/518, pgTAP 584/584, e2e 17/17 on a fresh build (Turnstile, staff sign in, uploads fine
  under the CSP). **Spec drift:** closed on 2026-10-12 (spec 0004 amended in place, see below).
- **2026-10-12:** XPay documentation read (`docs.xpay.app`, 61 guide pages and the OpenAPI file) against
  the question log: `docs/xpay-support-brief.md` section 9 answers or part answers 29 of 58 questions,
  and names the 14 the docs say nothing about (money terms, limits, disputes, legal pages, source IPs,
  support). New facts that change the plan: register **seven** webhook events (add `refund.failed`);
  **ValU must be enabled** on the account or session creation fails; refunds need available balance;
  the hosted page has no Cancel button (`cancelUrl` fires only on a failed attempt); webhook retries
  are documented (live 13 over about 3 days, test 5). Spec 0004 amended in place to match the built
  code and these facts (AC-21, AC-24 to AC-26, AC-28 to AC-30, AC-35, routes, value sourcing,
  follow-up; `rationale.md` has the dated update). Q24 stays open.
- **2026-10-12:** Logo added (owner sent the wordmark and app icon as PNGs). The wordmark is traced to one
  SVG path (`<Logo>`, `currentColor`) and replaces the text name in every header and standalone page:
  public header, staff frame, admin bar (white), agency portal, home, not found, global error. The icon
  is rebuilt as geometry and served through Next metadata files (`src/app/icon.svg`, `favicon.ico`,
  `apple-icon.png`); masters in `docs/design/brand/`. Checked in the browser pane at 390px, EN and AR
  (start aligned, not mirrored, no overflow). The dev server CSP also allows Vercel Analytics and Speed
  Insights debug scripts (`va.vercel-scripts.com`, development only; deployments load them from our
  origin). Emails still show the name as text.
- **2026-10-12:** Slice 05 merged (PR #9, squash `c88fcf8`), 5 of 5 CI checks green. Migration
  `payments` applied to the cloud project (CLI re-logged in to the Jawla account and linked; dry run
  listed only that migration; `list_migrations` shows version `20261010140524`, tables empty). Vercel
  deployed `main`; `jawla-coral.vercel.app` serves the new headers and icon. Production still takes no
  payments: it needs S1 and S6 (below). `leal.world` showed an untrusted certificate chain from this
  machine only; check it from another network.
- **2026-10-12:** Spec 0005 (position 06: home page, listing with search, filters, and sort, destination
  pages, featured trips, admin hero and destination images, agency title and partner agencies row,
  sitemap, and a guest display currency) written with `/architect`
  (`docs/specs/0005-discovery-pages-and-currency/`). The ExchangeRate-API Open Access feed was checked
  live (EGP, USD, EUR, GBP present; terms read: commercial use allowed, credit link required, no uptime
  promise). Cross checked on Opus (25 gaps, 13 soundness issues, all applied; two shape changes: the
  listing is filtered in TypeScript, and rates refresh by an hourly job). **Accepted by the owner.**
  26 acceptance criteria and 18 tasks in two slices, 06a core and 06b currency, one migration each.
  06b needs the owner's Vault secret `fx_refresh_url` (S15). Not built yet.
- **2026-10-12 (owner report in chat, not checked by Claude):** S1 done (XPay test keys, webhook with the
  seven events, ValU enabled, `PAYMENT_PROVIDER=xpay`, `XPAY_SECRET_KEY`, `XPAY_WEBHOOK_SECRET`,
  `CRON_SECRET`), S6 done (Resend key and sender, Vault `reconcile_url` and `reconcile_secret`, click and
  open tracking off), `leal.world` added to the Turnstile hostnames, production redeployed, XPay chased on
  Q24 (no answer recorded yet). Still open: S7 WhatsApp number, S11 uptime monitor, S15 after 06b.
  **Next check:** XPay test mode end to end (one real test payment, webhook, confirmation email).
- **2026-10-12:** Position 06a started on `pos/06a-discovery` (spec 0005), not committed. Tasks 1 to 4
  built: migration `discovery` (featured flag, destination image, agency title, `site_settings`
  with its guard and audit, storage folders, `api.trips_next_departures`), applied locally; pgTAP
  655/655 (new `060_discovery`, 71 checks; `005`, `020`, `022` updated on purpose); `db lint` clean
  for the new functions; types regenerated; `src/lib/discovery/` (params, listing, cards, home, seo,
  queries) with 29 unit tests; `src/lib/content/` actions (destinations, hero image),
  `setAgencyTagline`, `isFeatured` on trip updates and the editor checkbox, `q` scrubbed from
  analytics and error reports. Typecheck and lint clean.
- **2026-10-13:** Position 06a tasks 5 to 12 built (not committed): `/trips`, `/destinations/<slug>`,
  and the new home page (hero, destination tiles, featured row, how booking works, trust with
  partner agencies, support band, footer), trip cards with real next dates and seats, GET form
  filters and sort, removable chips, empty states, numbered pages, the header search modes, the
  trip page breadcrumb link, `sitemap.xml` and `robots.txt`, `homepage_viewed`,
  `search_submitted`, `filters_applied`; admin `/admin/destinations` (add, rename, image),
  `/admin/home` (hero image), the agency title, the featured checkbox, audit labels. Checked in the
  browser pane at 390px in English and Arabic and at 1280px with local demo data; fixed a chip that
  wrapped, a 9px Arabic overflow in the sort row, and duplicate field ids on the destinations admin.
  Unit 572/572, pgTAP 655/655, e2e 19/19 (two new journeys; local runs need `-- --workers=2`),
  typecheck, lint, lint:rtl, and format clean. **Next:** commit and PR when the owner asks, then
  `/check verify` and a fresh model review before merge; 06b after.
- **2026-10-13:** `/check verify` on 06a (spec 0005): FAIL, then fixed with `/debug`, not committed. Search text
  (`q`) reached Sentry spans (Sentry 11 streams spans, so `beforeSendTransaction` never runs: the deny list in
  `sentry.shared.ts` now reads `SENSITIVE_PARAMS`), PostHog replay snapshots (`maskAttributeFn`, blocked hidden `q`
  inputs, masked echo heading, `scrubAnalyticsEvent` for every address PostHog attaches), and Sentry error replay
  (no scrub hook for DOM snapshots, so it pauses on addresses with `q` or `token` and resumes on clean pages). Also
  fixed: `admin.destinations.intro` message with `<web address>` (new `src/i18n/messages.test.ts` parses every
  message) and the 39px breadcrumb Home link on destination pages (now 44px). Unit 580/580, e2e 19/19 on a fresh
  build. **Still open for 06a:** amend spec 0005 in place (AC-2 card order puts "destination and agency" before
  the title; AC-10 "See all trips" sits beside the heading; `verify.md` step 3 wording), `/check verify` again,
  `/check review` on a different model, then commit and PR.
- **2026-10-13:** Spec 0006 (position 08: agency pages) written with `/architect`
  (`docs/specs/0006-agency-pages/`), cross checked on Opus (20 gaps, all applied), **accepted by the owner**.
  08a pages: `/agencies` listing, `/agencies/<slug>` profile, agency photos and videos, the 02b profile editor and
  trip page agency block pulled in, links from home, trip page, footer, and header (from 640px). 08b verification:
  admin records, private `verification` bucket, "Verified Provider" mark; Suspended also disables the agency.
  21 acceptance criteria, 16 tasks, two migrations, no new env vars. Built after 06a merges, ahead of 07 and 09.
- **2026-10-14:** Migration `discovery` applied to the cloud project (owner asked in chat: "apply all
  migrations"): `supabase projects list` showed only Jawla and linked, `db push --dry-run` listed only
  `20261012172704_discovery.sql`, then the push; `list_migrations` shows all seven; advisors add only
  `api.trips_next_departures` executable by anon (intended, like `trip_departures`). Production still runs
  `main`, so the new columns and function stay unused until 06a merges; the migration is additive.
  `/sync`: AGENTS.md status (06a built, 06b and spec 0006 not built) and the local `--workers=2` note,
  build-plan 06a row. If review changes the migration, the change ships as a new migration, never an
  edit of the applied file.
- **2026-10-14:** `/check verify` on 06a passed after the amendments (browser at 360 to 1280px, EN and AR,
  email on and off; unit 580, pgTAP 655, e2e 19). Found and fixed: `060_discovery` assertions read the
  whole audit log and failed on a local DB holding e2e rows (now scoped to the test's own entries).
  PR [#11](https://github.com/Moaz-Allam/Jawla/pull/11) open (06a plus spec 0006 as docs). `/check review`
  on Sonnet (author Opus; `docs/reviews/2026-10-14-pos-06a-discovery.md`): **Changes requested**, 0 blockers,
  2 majors, 3 minors, 6 nits, all open. Majors: search text still reaches Sentry in the `Referer` header
  and span attribute (add `referer` to the `httpHeaders` deny list and scrub `request.headers`), and
  PostHog heatmap events key `$heatmap_data` by the full address (set `capture_heatmaps: false`, scrub
  object keys). Minors: `site_settings.updated_by` readable by any signed in user (new migration, narrow
  the grant), a failed next dates call is a 500 on the front door, no unit tests for the content schemas
  and the language switch allowlist. Fix before merge.
- **2026-10-14:** All 11 review findings fixed on PR #11 (owner: "everything"; table in the review file):
  `Referer` denied and scrubbed in Sentry, PostHog heatmaps off and address keys rewritten, new migration
  `site_settings_read_grants` (signed in users read `id` and `hero_image_path` only), a failed dates call
  renders cards without a date line, content schemas and image action cleanup and the language switch
  allowlist tested, strict page parsing, Arabic hold plural, shared `slug` and `pagination` modules.
  Unit 615, pgTAP 657. The new migration is on the cloud project as `20261013220509` (the CLI was signed
  in to `alqafila` again, 403 on Jawla, so it went through the Supabase connector with the same SQL and
  the local file was renamed to the version the cloud recorded; the owner signs the CLI back in to Jawla
  before the next `db push`). **G1 agenda addition:** `api.trips_next_departures` takes up to 48 ids (2,880 seat
  counts in one anonymous call); no page asks for more than 12, so keep it, but rate limit or lower it
  at the same time as the other public read limits.
- **2026-10-14:** **PR #11 squash-merged to `main` (`4a4db7d`), 5 of 5 CI checks green.** Vercel built and
  aliased the production deploy by itself (`leal.world`, `jawla-coral.vercel.app`); `/`, `/trips`,
  `/ar/trips`, `/destinations/dahab`, `/sitemap.xml`, and `/robots.txt` answer 200 there. **Position 06a
  done.** Owner content steps now open: upload the hero and destination images, flag featured trips, enter
  agency titles (S15). Next in order: 06b (needs the Vault secret `fx_refresh_url`), 08a agency pages
  (spec 0006), 07 agency portal.
- **2026-10-14:** Spec 0007 (position 07: agency portal) written with `/architect`
  (`docs/specs/0007-agency-portal/`), cross checked on Sonnet (17 gaps, 8 soundness points, all applied),
  **accepted by the owner**. Five `api` definer functions (`agency_profile`, `agency_trips`,
  `agency_departures`, `agency_bookings`, `agency_set_departure_seats`), a guard change letting an agency
  change only `allocated_seats` on its own scheduled future departures, `agency_contacts` select narrowed
  to admins (the agency could read our internal notes through the Data API until then). 16 acceptance
  criteria, 12 tasks, one migration, no new env vars. Built after 08a (build order).
- **2026-10-14:** Spec 0008 (position 09: trip comparison) written with `/architect`
  (`docs/specs/0008-trip-comparison/`), cross checked on Sonnet (20 gaps, 6 soundness points, all applied),
  **accepted by the owner**. Picks in `localStorage` (one shared store), `/compare?trips=` rendered on the
  server from existing reads, compare toggle on every trip card and the trip page, a compare bar, brief rows
  plus mandatory fees, phone swipe table with sticky labels. 10 acceptance criteria, 9 tasks, no migration.
  Specs 0005 AC-2 and 0006 AC-2 amended in place for the card toggle.
- **2026-10-17:** Spec 0009 (position 11: admin operations) written with `/architect`
  (`docs/specs/0009-admin-operations/`), cross checked on Sonnet (15 gaps, 5 soundness points, all applied),
  **accepted by the owner**. Booking search and detail, payments view, one settlement per confirmed booking
  (trigger, 15 minute database job, manual moves with a payout reference), append only notes, admin cancel with
  a refund by the brief §19 policy through the existing XPay refund path, a payments trigger that holds the
  settlement on any refund (also one made in the XPay dashboard), `COMPLETED` 24 hours after departure.
  16 acceptance criteria, 9 tasks, one migration, G2 review needed (bookings, payments, refunds guards).
- **2026-11-07 to 2026-11-10:** Nothing merged between 2026-10-14 and 2026-11-07. PR
  [#13](https://github.com/Moaz-Allam/Jawla/pull/13) (terms and privacy pages) merged 2026-11-07 and PR
  [#12](https://github.com/Moaz-Allam/Jawla/pull/12) (specs 0007 to 0009, target schedule 2, the local
  merge gate) merged 2026-11-10, both without GitHub Actions: every run since 2026-11-07 ends in
  `startup_failure` at 0 seconds (with GitHub support). Details in the decision log (2026-11-07, 2026-11-10).
- **2026-11-10:** **Position 06b merged** (PR [#14](https://github.com/Moaz-Allam/Jawla/pull/14), squash
  `58f7dd1`; spec 0005 slice 06b, AC-20 to AC-26): header currency picker (EGP, USD, EUR, GBP; cookie
  `leal_currency`, no account), "about USD 29" under EGP prices on trip cards and the trip page, one
  estimates note per page with the feed's credit link, the listing price filter in the chosen currency
  (`cur`), `fx_rates` written only by `api.apply_fx_rates`, pg_cron `refresh-fx-rates` hourly calling
  `/api/cron/refresh-rates`. Review fixes before merge (`87950a3`: open redirect in the picker's return
  path, alert on a feed answer not newer than the stored rates, the EGP amount beside converted figures
  in the listing price hint, the estimates note under home's featured trips); no review file in
  `docs/reviews/`. Merged on the local gate: typecheck, lint, lint:rtl, format:check clean; unit
  646/646, pgTAP 686/686, e2e 21/21 (fresh build, one worker). Migration
  `20261110135711_display_currency` is on the cloud project (the owner's `db push` said up to date;
  `supabase migration list --linked` on 2026-11-19 shows all nine migrations on both sides). **Open:**
  S15 Vault secret `fx_refresh_url` is not confirmed; until it exists, production shows EGP only.
- **2026-11-10 and 2026-11-11:** Two footer changes pushed straight to `main` at the owner's request (no
  PR, no checks, not checked in a browser): `7e2890e` adds a location line; `fd19aec` changes it to
  "Hurghada, Red Sea, Egypt" (EN and AR) and shows the support number from `NEXT_PUBLIC_SUPPORT_WHATSAPP`
  as a `tel:` link ("WhatsApp support: +…"). GitHub Actions failed to start on both pushes.
- **2026-11-16:** **Target schedule 2 missed.** It aimed for 06b, 08a, 07, and 09 live by 2026-11-16;
  only 06b landed, and no position work happened after 2026-11-10. Order unchanged: 08a →
  07 → 09 → 08b → 11 → 12 → G2 → 13. New dates set on 2026-11-19 (target schedule 3, entry below).
- **2026-11-19:** Handover to a new Claude Code account (handoff note kept locally, not committed).
  Access: the Supabase CLI lists Jawla and is linked to it; `gh` is signed in; this account has no
  Supabase, Sentry, Vercel, or PostHog connector yet. Owner: CI means the remote GitHub checks, and local
  Docker starts only when really needed (decision log; replaces the 2026-11-10 local merge gate). Owner
  set **target schedule 3**: 08a by 2026-11-20, 07 by 2026-11-22, 09 by 2026-11-24. Docs synced after
  06b (build plan, AGENTS.md status, launch line, and CI line, this file, project overview §1).
  Docs PR [#15](https://github.com/Moaz-Allam/Jawla/pull/15) merged (`bce2058`) on green GitHub checks:
  the first Actions run since 2026-11-11, so **GitHub Actions works again**.
- **2026-11-19:** **Position 08a built** on `pos/08a-agency-pages` (spec 0006 slice 08a, tasks 1 to 11),
  not committed. Migration `agency_media` (table, paths, 12 photos and 2 videos under the agency row
  lock, only position and caption change, the contact rule `private.contact_in_text` in the agency and
  media guards, anon reads for active agencies only, audit `agency_media.created` and `.deleted`);
  pgTAP first: new `080_agency_media` (56 checks) and `081_agency_media_race`, failing before the
  migration; all 747 pass. `src/lib/agencies/` (contact rule, schemas, list, params, profile, loaders,
  eight admin actions), shared media helpers (`src/lib/media/server.ts`), `/agencies` and
  `/agencies/<slug>` (header, facts, About, gallery, trips through `ListingView`), links from the home
  row, trip page agency block, footer, and header (`nav`, from 640px), admin profile editor, logo field
  (browser shrink to 512px), and the shared `MediaManager` for agencies, sitemap entries,
  `agency_viewed`. Unit 733/733 (87 new), typecheck, lint, lint:rtl clean; new e2e
  `agencies.spec.ts` 2/2 on a production build (the full suite runs on GitHub). Checked with Playwright
  on the dev server at 360, 390, 430, and 1280px, English and Arabic: 200s, the unknown agency 404, no
  horizontal scroll; the admin page refused an email in About, saved the profile, and uploaded a logo
  (kept as PNG, transparent) and a photo. Found and fixed: the gallery's phone counter sat under the
  "Gallery" button on Arabic pages (trip pages too, since 02a). Spec 0006 amended in place (contact rule
  in the guards, `moveAgencyMedia` signature; rationale build notes). New Arabic strings need the native
  speaker review (build plan track). **Next:** owner says commit and PR; fresh context review before
  merge; migration to the cloud project before the code ships (spec 0006 deploy order).
- **2026-11-19:** PR [#16](https://github.com/Moaz-Allam/Jawla/pull/16) open. Migration `agency_media`
  applied to the cloud project (CLI linked to Jawla, dry run listed only it; `migration list --linked`
  matches). First CI run: 21/23 e2e, the two new journeys assumed another listed agency (a fresh CI
  database has none); fixed in `31d4d38`, then all checks green. Fresh context reviews
  (`docs/reviews/2026-11-19-pos-08a-slice-review.md`: Approve, 0 blockers, 0 majors, 5 minors, 4 nits;
  `docs/reviews/2026-11-19-pos-08a-security-review.md`: no critical or high, 1 medium, lows and
  guardrails). Fixed: the trip page agency block is no longer one link (only a secondary "View agency"
  button, so 08b's "i" control can sit beside the name), owner neutral media limit and duplicate
  messages, a table driven pgTAP check of `contact_in_text` with the TypeScript examples, the error text
  on digit runs, no count line above "No trips here yet.", logo removal errors shown, amendment markers,
  a linear time email pattern and `abort` on over long text, no pattern built from a malformed id, the
  media path from the database id. Owner (Q27): office area and both names now follow the contact
  rule too (migration `agency_contact_rule_names`, AC-7 amended). ~~Deferred: harden the contact rule against invisible and bidi characters, lookalike digits, and
  other separators~~ done 2026-11-19 (migration `contact_rule_hardening`, owner: "do it in order").
  **Still open, no gate:** run `081`'s racer as an admin session.
  Accepted: the cleanup check and delete are not atomic (two admins on the same file within
  milliseconds can break an image). Before G3 keeps any data: a read only check of stored `about` and
  `tagline` (the guard checks only changed values).
- **2026-11-19:** Q27 shipped as migration `agency_contact_rule_names` (pgTAP green on GitHub first, then
  pushed to the cloud project after a dry run; both 08a migrations match there). **PR #16 squash merged
  on green checks. Position 08a done**, one day ahead of target schedule 3.
- **2026-11-19:** Position 07 built on `pos/07-agency-portal` (spec 0007, all 12 build tasks), tests
  first: pgTAP `070_agency_portal` (55: each function per caller, the 168 hour window, the `recent`
  view, clamps, every seat refusal in order with its detail, the audit entry, the guard's agency path,
  no direct table reads incl. `agency_contacts`) and `071_agency_seats_race` (14: a seat cut against a
  hold and against a late confirmation, both orders, in two sessions); `005`, `020`, `030` updated.
  Migration `agency_portal`: five `api` definer functions, the departures guard's agency path,
  `agency_contacts` select admin only. App: `src/lib/portal/` (queries, params, labels, schemas,
  action), the portal layout and nav, dashboard, trips, trip departures with the seat editor, bookings
  with GET filters and the windowed contact cells, profile (read only, plus the moved login form), the
  portal 404; `ref` stripped from analytics addresses; EN and AR messages (numbers preformatted, so
  Arabic pages keep Western digits). Local: pgTAP 22 files / 821, unit 757, e2e `portal.spec.ts` 2/2
  and `staff.spec.ts` 6/6, typecheck, lint, lint:rtl, format clean; screenshots checked at 360, 430,
  and 1280 pixels in both languages. The deferred contact rule hardening is **not** a 07 gate: 07's
  only agency write is seats and the profile stays read only (decision log, Default).
- **2026-11-19:** PR [#17](https://github.com/Moaz-Allam/Jawla/pull/17) open, first CI run all green.
  Migration `agency_portal` applied to the cloud project (dry run listed only it; `migration list
  --linked` matches). Fresh context reviews (`docs/reviews/2026-11-19-pos-07-slice-review.md`: Approve,
  0 blockers, 0 majors, 7 minors, 6 nits; `docs/reviews/2026-11-19-pos-07-security-review.md`: no
  critical, high, or medium). Fixed: trip page metadata no longer reads trips for a signed out visitor,
  "(Egypt time)" on phone cards, the dashboard tap target, pgTAP for the write and guard by a temporary
  password and a disabled login, more guard columns, the 167 and 169 hour edge, the refund on a late
  payment, a cut racing a live hold's payment, closed Zod codes, a portal catch all 404, a test that keeps
  Arabic portal numbers in Western digits. Owner: a reference search ignores Upcoming or Past (slice review nit 9; done on
  `fix/07-reference-search`). Follow ups: ordering tie tests, table `role`
  attributes, e2e for the past view and the refusals that remove a row.
- **2026-11-19:** First CI run after the fixes failed in pgTAP: the edit script had turned `$$` into `$`
  in the new `070` and `071` cases; restored in `f90aa98`, then all checks green (pgTAP, e2e, build).
  **PR #17 squash merged on green checks. Position 07 done**, three days ahead of target schedule 3.
- **2026-11-19:** Owner: "do it in order". PR [#18](https://github.com/Moaz-Allam/Jawla/pull/18) merged (a booking reference
  search ignores Upcoming or Past; migration `agency_bookings_reference_any_time` on the cloud). PR
  [#19](https://github.com/Moaz-Allam/Jawla/pull/19) merged (contact rule hardening, migration `contact_rule_hardening` on the cloud;
  its security review's three mediums fixed, review in `docs/reviews/`).
- **2026-11-19:** Position 09 built on `pos/09-comparison` (spec 0008, all 9 build tasks, no migration):
  shared trip wording in `src/lib/trips/display.ts`; `src/lib/compare/` (params, rows, picks, queries)
  with unit tests whose translator fails on missing keys; the compare store, toggle, bar, Reserve bar row,
  table, and `/compare`; path aware language switch; the hero line restored; the 06b estimate in the price
  row. Local: unit 813, e2e `compare.spec.ts` 2/2 (brief test 10, EN and AR), typecheck, lint, lint:rtl,
  format; screenshots at 360, 430, 1280 pixels in both languages. The e2e seeds trips through the guards
  (a Storage object record and photo row each; covers render a broken image there).
- **2026-11-19:** PR [#20](https://github.com/Moaz-Allam/Jawla/pull/20), CI green. Fresh reviews (`docs/reviews/2026-11-19-pos-09-reviews.md`):
  slice Approve (0 blockers, 0 majors, 6 minors), security no critical, high, or medium. Fixed: a stale
  store write across tabs, the bar's measured height for its spacer and the scroll padding, the Reserve
  bar row's scroll padding, Destination as English content, the title tap target, stronger tests, trip
  a's rows in the e2e. Accepted for G1: no rate limit or cache on `/compare`, alert volume. Follow up:
  the Arabic journey picks from a card. **PR #20 squash merged on green checks. Position 09 done**, five
  days ahead of target schedule 3. The launch date is open (Q26): the owner sets it now that 09 has landed.
- **2026-11-20:** Position 08b built on `position-08b-verified-provider` (spec 0006 slice 08b, tasks 12 to
  16). Migration `agency_verification`: `agency_verifications` and `agency_verification_items` (admins
  only), the private `verification` bucket, `agencies.verified_at` (anon readable, written only by the
  status trigger: depth rule in `guard_agencies`), Suspended disables the agency and Enable is refused
  while Suspended, audit without notes, values, or document paths (own writer, not `audit_row_change`).
  App: `src/lib/verification/` (actions, reads, rules), the admin Verification section and list pill,
  audit names, and the "Verified Provider" mark on the five surfaces (`VerifiedBadge`, `VerifiedInfo`).
  Local: pgTAP 912 (090: 76 new), unit 864, e2e `verification.spec.ts` plus the agency, staff, and trips
  journeys 12/12 (three scoped their Access checkbox), typecheck, lint, lint:rtl, format. A changed value
  clears an item's check even when ticked in the same save (the admin checks it again). **The mark's
  wording (EN and AR) is a draft: owner approval is the launch gate.** Local note: another project's
  `next start` held port 3100, so local e2e ran with `E2E_PORT=3150`.
- **2026-11-20:** PR [#21](https://github.com/Moaz-Allam/Jawla/pull/21). Fresh reviews
  (`docs/reviews/2026-11-20-pos-08b-reviews.md`): slice "fix then merge" (0 critical, 2 majors, 4 minors,
  5 nits), security no critical, high, or medium (2 lows, 5 guardrails). Fixed before the migration was
  applied: a used document cannot be deleted (no swap behind a checked mark), the stored bytes' signature
  must match the extension, a document replace only over the path read (`item_changed`), the
  Verification `ban_sync_failed` message, a real pgTAP check of a kept mark, hover and Enter on the "i"
  control, comments. Migration `agency_verification` applied to the cloud project (dry run listed only
  it; `migration list --linked` matches). **Owner launch gate:** approve the mark's wording (EN and AR)
  and decide whether Approved should require every item checked (today 0 of 5 can be approved with a
  confirmation tick). Accepted for G1: the signed link lifetime is a UI convention (any admin session can
  sign longer; a link outlives a ban), no sweep of orphaned verification uploads, no e2e for link expiry
  or the post Suspended ban, no concurrent Suspend and Enable test, replica mode race fixtures without a
  record. Local e2e under heavy machine load (another project's video render) timed out; merge relies on
  the remote CI checks. **PR #21 squash merged on green checks. Position 08b done.**
- **2026-11-20:** Owner picked in chat ("go with yours"): keep the mark's draft wording (approved), Approved
  needs every requirement checked, then position 11, and launch November 28, 2026. Follow-up branch
  `fix/08b-approval-needs-all-checks`: migration `verification_approval_requires_checks` (the requirement
  list in `private.verification_requirements()`, approval refused until all are checked, checked items
  locked while Approved, item writes lock the record row so an approval and an untick cannot both pass,
  approved records without every check moved to Under review). App: the confirmation tick is gone; the
  form says how many are checked; `unchecked_items` and `verification_approved` messages. pgTAP 090 (83).
- **2026-11-21:** Position 11 built on `pos/11-admin-operations` (spec 0009, one slice, migration
  `admin_operations`): settlements with their trigger, payments hold trigger, guard, backfill, and batch
  function; append only booking notes; the operations job (eligibility, CONFIRMED -> COMPLETED);
  `api.admin_cancel_booking` with admin branches in the bookings, payments, and refunds guards;
  `admin_search_bookings`, `admin_payment_counts`, `admin_list_settlements`; the cancellation email kind.
  App: `/admin/bookings` and its detail page, `/admin/payments`, `/admin/settlements`, the audit booking
  filter, the tourist booking page refund line for these cancels, `customer` stripped from analytics.
  pgTAP 1027 (100: 98, 101 race: 8). The race test caught a real bug before review: the refund guard's
  new "only an admin cancel creates `booking_cancelled` refunds" check also blocked the system's later
  updates of those refunds (provider id, REFUNDED); fixed to inserts only, with a pgTAP case. Calls made
  without asking: the backfill covers only bookings that reached CONFIRMED (system cancels before
  confirming get none); test files are `100` and `101` (`080`, `081` taken); a settlements list function
  (totals in SQL, as the spec's value sourcing asks).
- **2026-11-21:** PR [#23](https://github.com/Moaz-Allam/Jawla/pull/23). Fresh reviews
  (`docs/reviews/2026-11-21-pos-11-reviews.md`): slice "fix then merge" (CI never ran; 5 majors),
  security no critical or high (2 medium, 3 low). All fixed in the migration before it is applied (a
  dashboard refund after payout now alerts, after commit steps are isolated, admin reasons can never be
  read as system codes, payout times belong to the guard, the admin branches need a transaction marker
  only the cancel sets, the detail page uses the exact expiry rule) with more pgTAP (100: 111, 101: 13).
  **Blocked:** GitHub Actions does not start ("recent account payments have failed or your spending
  limit needs to be increased", also on `main` since PR #22); the host had about 1.3 GB free memory, so
  pgTAP and e2e after the fixes have not run. Migration `admin_operations` is not on the cloud project.
- **2026-11-28:** Launch date passed with 11 in PR and 12, G2, and 13 unbuilt. A new date is owed (owner).
- **2026-11-29:** Owner made the repository **public** in chat so GitHub Actions runs free (billing still
  failing on the private repo); the full history was scanned first (no keys, tokens, or private env files
  ever committed; the support WhatsApp number is already public). Now public too: `docs/reviews/` with the
  open G1 agenda, `docs/xpay-support-brief.md`, the brief; code under MIT. First CI run on PR #23 found
  what the blocked runs had hidden: pgTAP `101` test 8 expected 0 confirmed seats while booking 3 was still
  confirmed (test fixed to 2); and the admin cancel panel and both settlement forms unmounted on the
  revalidation after a successful action (the refreshed page no longer offered them), losing the result
  notice and the refunded after payout warning. Fixed: those forms stay mounted (`cancellable` / `empty`
  props). Local run (Docker up): pgTAP 1045/1045, unit 906/906, e2e 30/30; then CI green on all three
  jobs. Migration `admin_operations` applied to the cloud project (dry run first; local and remote history
  match). Cloud advisors not checked: the Supabase connector refuses Jawla (permission error; owner to
  reconnect it). **PR #23 squash-merged to `main` (`6291196`). Position 11 done.**
- **2026-11-29:** Spec 0010 (position 12: support links and analytics audit) written with `/architect`,
  **accepted by the owner** (cross check skipped). Found: every §22 page but the trip page already had
  the prefilled WhatsApp link, and all 11 §38 events already fire, but nothing proved it (e2e ran with
  no PostHog token). Owner picks: trip page link with title + address; abandonment by PostHog funnel
  (the in tab `checkout_abandoned` stays partial); e2e intercepts `/ingest` with a fake token; no
  `support_clicked` event; live check by Claude once S9 is fixed. No migration.
- **2026-11-29:** Position 12 built on `pos/12-support-analytics` (spec 0010 tasks 1 to 6): trip page
  WhatsApp link (title and address, text only in preview); e2e builds run PostHog with the fake token
  `phc_e2e_local_only` and send `/ingest` to a local sink (`e2e/support/ingest-sink.mjs`, a second
  Playwright web server); `e2e/analytics-support.spec.ts` asserts the support links and all 8 browser
  events with a personal data guard; `server-analytics.test.ts` covers the server door. Found:
  posthog-js drops events from automated browsers (`navigator.webdriver`), so the fake token alone
  turns off its bot filter; the global e2e timeout went to 60 s (PostHog adds load per page). Spec
  AC-2 and AC-4 amended for the return page and the sink. Local: unit 913, e2e 30/31 then the flaky
  one green on rerun (overloaded host). Task 7 (live PostHog check) waits on S9.
- **2026-11-29:** PR [#24](https://github.com/Moaz-Allam/Jawla/pull/24) CI green on all three jobs (e2e
  4m41s on GitHub's runners, so the local timeouts were host load). **Squash-merged to `main`
  (`f1a4324`). Position 12 built**; spec 0010 stays In Progress until the AC-7 live PostHog check (after
  S9) is recorded here.
- **2026-11-29:** Spec 0011 (admin authenticator app two step login, the G2 auth item) written with
  `/architect`, cross checked on another model (Sonnet, security reviewer: 1 blocker, 8 majors, all
  fixed in the spec), **accepted by the owner**. Owner picks: admins only, forced setup at next sign
  in, one factor, once per sign in, recovery by an owner script (`admin:reset-two-step`), enforced in
  the database (`private.is_admin()` needs `aal2`) and the app; local seed key plus an RFC 6238 helper
  for e2e (no new dependency). The build starts with AC-0: prove on the local stack that a password
  only session cannot swap a verified factor and that `aal2` survives refresh. Accepted risks to
  record at build: first setup race, per IP code rate limit, one hour token window after a reset.
  Owner: TOTP on in the cloud dashboard before that merge, then set up at once.
- **2026-11-30:** Spec [0012](../docs/specs/0012-tourist-accounts.md) (tourist accounts, position 14,
  owner addition beyond brief §40) written, cross checked, **accepted by the owner**. Owner picks: code plus link email sent
  through our Resend door (server `generateLink`, sign up stays off), ownership in definer functions
  matching the confirmed Auth email to `lead_email`, list shows confirmed and later states, route
  `/bookings`, entry points header, booking page, and confirmation email, staff emails get nothing,
  unconfirmed tourists purged after 24 hours, delete via support only, tourist accounts kept at G3.
  Built after G2 and before 13, with its own fresh security review. Reviews go to a later spec. After
  the cross check: 8 digit code checked in the browser, answer fixed at 1.5 s with the work in
  `after()`, staff sessions need a password `amr` (closes Supabase's emailed code path into staff
  areas), rule 9 gains the tourist view path, per email lockout up to 10 minutes accepted.
- **2026-11-30:** Spec 0011 built on `pos/g2-admin-two-step` (not pushed). **AC-0 proved** on the
  local stack (`e2e/two-step-platform.spec.ts`, kept in the suite): an `aal1` session of a user with a
  verified factor cannot unenroll it or enroll another (`insufficient_aal`), and `aal` survives a
  refresh both ways. Found: Supabase accepts the same code again within its 30 second step; the local
  factor secret is plain base32. Migration `admin_two_step` (`private.is_admin()` needs `aal2`;
  `api.record_two_step_enrolled`, `api.end_user_sessions`, `api.record_two_step_reset`; the reset
  pair is in `api` because `private` is not exposed), app guards (`two_step_required`, routing),
  `/account/two-step` (English only), `npm run admin:reset-two-step`, the seeded local admin key,
  `e2e/support/totp.ts`, and the journey `e2e/two-step.spec.ts`. Every pgTAP admin claim now carries
  `aal2`. Build notes and the two deviations (reset functions in `api`; an admin with an
  authenticator enters the code before a password change) are in spec 0011. Local results: pgTAP 1089/1089, unit 979/979, typecheck, lint, lint:rtl, and format clean; e2e 34/34 (the last full run at 2 workers took 12 minutes on an overloaded host and timed out 3 journeys, a different 3 each run; those passed on a rerun). **The migration is not on the cloud project** and TOTP is still off there:
  rollout is owner step S16 (TOTP on in the cloud before that merge, then set up at once). Not
  pushed, no PR yet.
- **2026-11-30:** Fresh G2 reviews of spec 0011 (`docs/reviews/2026-11-30-g2-two-step-*`): no
  critical or major finding. Fixed on the branch: `is_admin()` also needs a live `aal2` row in
  `auth.sessions` for the token's session and at most one verified factor, and the app confirms the
  session with Supabase Auth on every admin request, so a reset ends admin rights at once (C1, C3);
  an `aal1` admin with an authenticator cannot edit their own row through the Data API (C2); setup
  removes any other factor after verify (L1, which Supabase already prevents: probed); password and
  email changes at `aal1` proved refused (L3); stronger pgTAP cases, the reset entry stores what was
  removed, script and lock fixes. Spec ACs amended. pgTAP counts that span whole tables need a fresh
  `db:reset` (leftover e2e rows break three of them). Local results: pgTAP 1105/1105 on a fresh database, unit 979/979, typecheck, lint, lint:rtl, and format clean; e2e not rerun after these fixes: Docker Desktop stopped (host out of memory) during the run, so the e2e result after the fixes is still owed.
- **2026-11-30:** PR [#26](https://github.com/Moaz-Allam/Jawla/pull/26) CI green on GitHub (typecheck,
  lint, unit, build, pgTAP, e2e in 5m28s, the first e2e run after the review fixes). Owner confirmed
  TOTP on in the cloud dashboard; **squash-merged to `main` (`7b184e2`)**. Migration
  `admin_two_step` reached the cloud project through the **Supabase GitHub integration on the merge**
  (`db push` afterwards: up to date). New fact: merges to `main` now deploy migrations on their own,
  so a migration lands with its merge, not at a separate `db push`. Before the merge, cloud `postgres`
  was confirmed to read `auth.mfa_factors` and read and delete `auth.sessions`; after it, read only
  queries confirmed the new functions, trigger, and grants. Vercel production deployed; live probe of
  `/account/two-step` redirects to `/login`. The owner set up their authenticator: one
  `staff.two_step_enrolled` entry and one verified factor. **Spec 0011 Accepted; G2's auth item done.**
- **2026-11-30:** PR [#25](https://github.com/Moaz-Allam/Jawla/pull/25) (Code Arena: unused mock
  parameter in `media-actions.test.ts`) squash-merged by the owner's choice (`d29ef7d`, CI green).
  Gate G2 work on `pos/g2-gate`, draft PR [#28](https://github.com/Moaz-Allam/Jawla/pull/28): e2e
  journeys for brief tests 8 and 9 through the admin cancel (owner decision 2026-11-30, decision log),
  run first on GitHub CI (host at 1.6 GB free, Docker stopped). Tourists cannot book inside the 24
  hour sales cutoff, so each journey pays a booking five days out and the db helper `departWithin`
  moves the departure, the booking's snapshot, and the settlement's due time to 12 hours ahead with
  the guards off for that one write (time passing, like `expireHold`).

  **Brief §43 tests 5 to 10, evidence (gate G2):**

  | Test | What it proves | Evidence (file → test) |
  |---|---|---|
  | 5 | An agency cannot cut seats below booked + held: the portal refuses with the floor, the database refuses too | `e2e/portal.spec.ts` → "an agency sees live seats, is refused below the floor, adds 5 seats, and sees its booking (… brief tests 5 and 6)"; Arabic refusal in "the Arabic portal: …"; database floor in the departures guard pgTAP |
  | 6 | An agency adds 5 seats and the public availability changes on the next load | `e2e/portal.spec.ts` → same journey as test 5 |
  | 7 | Tourist cancel more than 24 hours ahead (admin on their behalf): full refund, confirmed by the provider's webhook, seats back, settlement held, email | `e2e/admin-operations.spec.ts` → "an admin finds, notes, and cancels a booking with a refund, …"; pgTAP `100_admin_operations` → "a customer cancel more than 24 hours ahead refunds in full" |
  | 8 | Tourist cancel inside 24 hours (admin on their behalf): no refund, payment stays paid, agency still owed, booking page and email say no refund, seat freed | `e2e/brief-cancellations.spec.ts` → "brief test 8: a tourist cancelling inside 24 hours gets no refund …"; pgTAP `100_admin_operations` → "a customer cancel within 24 hours refunds nothing" |
  | 9 | Agency cancel (admin on its behalf), inside 24 hours too: full refund confirmed by webhook, settlement held, page and email say the agency cancelled, seat freed | `e2e/brief-cancellations.spec.ts` → "brief test 9: an agency cancelling gets the tourist a full refund, even inside 24 hours …"; pgTAP `100_admin_operations` → "an agency cancel refunds in full, inside 24 hours too (brief test 9)" and "the agency cancel inside 24 hours requests one full refund and holds the settlement" |
  | 10 | Three trips compared at 390px: readable, the table scrolls to the third trip with the row labels held in place, no sideways page scroll, English and Arabic | `e2e/compare.spec.ts` → "a tourist picks trips, the fourth replaces the oldest, compares, … brief test 10"; "the Arabic comparison: …" |

  Tests 1 to 4 were shown at G1 (`e2e/checkout.spec.ts`, `e2e/payment.spec.ts`, pgTAP races).
- **2026-11-30:** First CI run of PR #28: typecheck, lint, unit, build, pgTAP green; e2e 36 passed
  (tests 8 and 9 included) and 1 failed twice: `analytics-support.spec.ts` lost `homepage_viewed`
  because the visitor left the homepage at once (PostHog's queued batch dropped on a loaded runner; a
  race in the test, never seen on `main`). Fixed: the visitor now stays on the homepage until its event
  arrives, matched on the PostHog id read from the page (`posthogDistinctId`).
  **Second independent G2 review** (fresh context `slice-reviewer` and `security-reviewer`, Opus):
  [`2026-11-30-g2-slice-review.md`](../docs/reviews/2026-11-30-g2-slice-review.md) and
  [`2026-11-30-g2-security-review.md`](../docs/reviews/2026-11-30-g2-security-review.md). No critical
  or major finding; the database holds rules 1, 3, 5, 6, 7, 8 in the portal, the admin cancel and
  refunds, and booking access. Marked fix before merge: R1 and R2 (two test 8 assertions that could
  not fail), fixed. Also fixed: `departWithin` writes in replica mode (R3, L1: no table locks on other
  workers), pgTAP 100 b5 cancels as the agency 12 hours out and checks refund, payment, settlement
  (R4, plan 112), the English comparison checks the sticky row labels (R6), comment (R7). Left as
  follow-ups (Blockers below): S1 (a refund XPay reports failed can never complete in the app; before
  G3), S3 and R9 (booking links cannot be revoked; position 10 is after launch), S4 (failed checkout
  cookie checks not counted), S5 (record the "Refund in full anyway" override), S6 (free text cancel
  reason kept forever in the audit log), R5 (database boundary test for the 24 hour line, needs a
  migration). Owner calls: S2 (audit agency reads of tourist contacts?) and R8 (AC-7 live PostHog
  check after S9 is listed before G2: do it or waive it).
- **2026-12-05:** Customer pages UX round 4 (spec 0013, on `redesign/0013-customer-pages`, nothing
  committed). A friend found booking confusing; audit in
  [`docs/research/2026-12-05-customer-ux-audit.md`](../docs/research/2026-12-05-customer-ux-audit.md).
  Owner picked "Travelio look, marketplace flow" and accepted Round 4 (AC-14 to AC-24). Built: one
  `BookingWidget` (phone bottom sheet, one Reserve, `#dates` opens it), compact trip hero with price and
  next date on the first phone screen, checkout step line, open order summary, "Pay now", field errors
  that clear on change, "Most chosen" nationalities, booking page "What happens next", home trimmed
  (promise tiles, numbers band, destination strip removed; trust facts folded into How booking works),
  support blocks hidden without a number, `/trips?dest=` chips and filters applied on change (Enter
  too), one header everywhere (currency in the phone Menu), three page templates (browse, detail,
  checkout), customer type sizes on tokens only; `partnerAgencies` and `platform.partnerAgenciesMax`
  removed (the spotlight takes `platform.homeAgenciesMax`, 6). Owner asked mid build: "make sure that the design is
  consistent through all pages"; swept every customer page at 375px and desktop, EN and AR, no sideways
  scroll. The e2e runs also caught and fixed: the phone trip page had lost the estimates note
  (spec 0005 AC-25), the destination page had lost its breadcrumb (spec 0005 AC-18), the confirmed
  booking page showed "Contact support" twice, and Enter in the price filter did nothing. Local:
  typecheck, lint, lint:rtl, format:check clean, unit 997 passed; e2e (local, `--workers=2`) green on
  the 14 customer and booking spec files: agencies, checkout, compare, currency, departures,
  discovery, payment, portal, admin-operations, analytics-support, brief-cancellations, verification,
  trips, redesign. Specs now open the phone sheet with `openTripDates` (`e2e/support/payments.ts`).
  Still owed: the full suite on CI, the AC-10 screenshots, and the owner's go to commit.
  Same day, owner review of the home page: every customer button blue (`dark` now renders as
  `primary`; the "Find a trip" pill and search buttons too), the home hero uses the owner's Sharm el
  Sheikh bay photo (`public/images/home-hero.jpg`) when no admin hero is set, a wider desktop hero
  column, "How booking works" and the closing "All of Egypt" band removed from home (`StepTabs`
  deleted), more bottom padding in the agencies spotlight card, agency list cards show the newest
  trip cover, and `<html>` gets `suppressHydrationWarning` (a browser extension added attributes).
  Rule from the owner: e2e runs on GitHub Actions only, repo public for the run then private again.
  Second owner review the same day (uncommitted on top of `aecbca9`; handoff
  `docs/handoff-2026-12-05.md`): the header Menu removed (spec 0013 AC-24 amended), full width header,
  sticky after the photo hero with its search shown only then (`HeaderShell`), currency picker at every
  width; darker hero overlay; more space before the peach agencies band; the footer photo fades from
  peach on home (its white cloud hidden there: it showed a hard edge); taller Reserve Now; **agency
  list filters**: destination select and "Verified providers only" (`?dest=`, `?verified=1`, applied on
  change, kept by pagination and search, filtered lists not indexed). e2e updated for the removed Menu
  (`redesign`, `currency`, `agencies` specs). Checked in the browser at 375px and 1440px, EN and AR, no
  sideways scroll. Then: darker, wider home hero with more bottom padding, more top padding on Featured
  trips, and the agency profile header became a collage of all its photos and videos (`AgencyCollage`;
  the gallery section below About removed). Local: typecheck, lint, lint:rtl, format clean, unit 1002
  passed. e2e not run yet (CI only).
  Then **spec 0014**: agencies upload their own logo, photos, and videos from the portal, live at once
  (owner, picked in chat), with migration `agency_self_media` (own folder storage policies, own row
  policies, both guards widened only for the agency's own data), pgTAP `082`, actions shared with
  admins (`requireMediaEditor`), and the portal profile reusing the admin media tools. Local: all pgTAP
  pass, unit 1004 passed. Merged 2026-12-05 (PR #29, CI green, 42 e2e).
- **2026-12-05 (later):** Fresh security review of spec 0014 (`docs/reviews/2026-12-05-0014-security-review.md`):
  no critical or high findings. Fixes on `security/0014-review-fixes`:
  - migration `agency_upload_limits`: at most 4 unused files per agency folder, and no upload under a
    name already in use;
  - the prepare actions remove the agency's own unused files older than an hour;
  - the portal states the media contact rule;
  - pgTAP `083` (16 tests: a real storage delete, logo type and size, a disabled agency).

  Local: pgTAP 1147 passed, unit 1007 passed. Owner decision: no admin review list; agency media
  stays live at once.
- **2026-12-05 (later): XPay test mode verified end to end** (spec 0015, `docs/specs/0015-xpay-test-mode-end-to-end.md`).
  - XPay's whole documentation and OpenAPI file were re-read, and the adapter matches it field by
    field.
  - The owner moved to a new XPay account: new `sk_test_` key and webhook secret in Vercel (Production
    and Preview), production redeployed, and the endpoint `https://leal.world/api/webhooks/xpay` has
    the 7 events.
  - New `npm run xpay:check` passed on every check.
  - On leal.world:
    - `BK-SQAEQ4` paid with test card 0008 and expiry 01/39; the signed webhook was answered 200, the
      booking was confirmed, and the email arrived;
    - a decline (expiry 05/39) returned to checkout with "Payment was not completed";
    - the admin cancel with refund produced 2 refund webhooks, both answered 200, and XPay shows the
      payment as Refunded;
    - the 10 minute recheck answered 200.
  - Code on the working tree:
    - the recheck no longer polls XPay (a self failed payment is looked up twice at most, a stale
      pending one once after its session ended and then every 6 hours);
    - the adapter honours `Retry-After` up to 3 seconds;
    - `xpay:check` script with tests.
  - Shipped as two PRs on the owner's go-ahead (security fixes; spec 0015).
- **2026-12-05 (later): Spec 0010 AC-7 live PostHog check passed; gate G2 ticked.** The PostHog
  connector (`posthog-leal`, S9) reads Leal's project (631004). All 11 brief §38 events were seen
  from leal.world on 2026-12-05: `homepage_viewed`, `trip_viewed`, `agency_viewed`,
  `compare_started`, `compare_viewed`, `checkout_started`, `payment_attempted`, `payment_succeeded`,
  `booking_confirmed`, `cancellation_requested` (the XPay run), and `checkout_abandoned` (reason
  `cancelled`, `BK-0KDEHM`, owner's cancel at 19:03 UTC). Their own properties hold only ids, counts,
  locale, total, and refund fields; no event value contains an `@` or an Egyptian phone number. The
  abandonment funnel (`checkout_started` → `payment_attempted`, 30 minute window) is saved as insight
  `BWirEWab`. Browser events carried the visitor's IP (`$ip`): on the owner's go-ahead the project's
  "Discard client IP data" (`anonymize_ips`) was turned on (rule 3). Spec 0010 Accepted.
- **2026-12-05 (later): Rates job live (S15).** pg_cron's `refresh-fx-rates` called
  `POST /api/cron/refresh-rates` on production at 19:25 UTC (answered 200), and trip pages show the
  estimate under the EGP price (`EGP 50,000 per adult, about USD 927` with USD picked).
- **2026-12-05 → 12-06: Position 14 (spec 0012, tourist accounts) merged 2026-12-06 in
  [PR #33](https://github.com/Moaz-Allam/Jawla/pull/33), on `main` 660a0de after #32.**
  - What it does: passwordless sign in at `/bookings` with an 8 digit code or a one tap link, made by
    Supabase Auth (`generateLink`) and sent through our email door. My bookings is matched in Postgres
    by the confirmed email. The booking page opens view only for the account. Staff need a password
    sign in (`amr`, AC-17). Unconfirmed tourists are purged daily.
  - Migration `20261205192208_tourist_accounts.sql` (not on the cloud yet: it goes live with the
    merge).
  - AC-0 proved on the local stack, plus two later probes: `amr` after TOTP is `[password, totp]`,
    and a tourist's own email change stays pending.
  - Fresh slice and security reviews (`docs/reviews/2026-12-06-0012-*.md`). Fixed:
    - pin the proved email (H1, C1);
    - `current_password` on staff password changes (M1);
    - a hermetic purge test;
    - a real link in the email;
    - privacy wording;
    - tones, separators, sign out for any tourist session;
    - stray user cleanup (I2);
    - fragment scrub (L4);
    - Referrer-Policy and `storage.objects` tests;
    - a global cap on sign in emails (M2, owner's word 2026-12-06; spec AC-9b): 20 an hour, 50 a
      day, `busy` for everyone over it, a warning from the 25th.
  - Checks: typecheck, lint, lint:rtl, format:check; unit 1159/1159; pgTAP 1244/1244 after
    `db:reset`; the 5 local platform probes pass. E2e green on GitHub Actions before the merge. The
    first run found a CI only bug in the e2e helper `localSql`: the Supabase CLI prints JSON under an
    AI agent but a text table on CI, so it now passes `--agent no -o json`.
  - Local demo data (owner request, local database only, gone at the next `db:reset`): 3 trips for
    Demo Agency with photos, videos, and dates; destination images; agency logo, photos, and videos;
    booking for `demo.tourist@example.com`.
  - Owner reported the S18 steps before the merge done (2026-12-06). Supabase's email templates need
    no change: tourist codes come from `generateLink`, which sends nothing, and go out through our
    email door.
- **2026-12-06:** Position 14b (spec 0016, owner design request the same day: "Build it as written",
  before G3 and launch) merged: PR #34, squash `a31af0f`:
  - "Sign in" replaces "Find a trip" and the My bookings link in the header; `/sign-in` ("Sign in or
    create an account") returns to `next`; a tourist gets a profile menu (email, My bookings, Match
    marked Soon, Settings, Sign out back to the page); staff get "Staff area".
  - Settings at `/account`: email (read only), email language (sign in emails), currency kept on the
    account (follows to a new browser at sign in), sign out everywhere, delete account
    (`api.delete_my_account()`, audited as actor role `tourist`; bookings stay).
  - My bookings lost its "Signed in as" card and the email in its empty text.
  - The currency picker is a full screen window with 31 currencies (Popular row first); migration
    `account_settings` widens `fx_rates` and gives each currency its own first rate bounds.
  - Match: "people who match your vibe" (owner), Arabic «توافق»; only the menu item for now.
  - Checks: typecheck, lint, lint:rtl, format:check; unit 1198/1198; pgTAP 1266/1266 after
    `db:reset`; local production build; e2e specs load (54 tests) but run on GitHub Actions only. A
    local walkthrough at 390 and 1280 px (EN and AR, screenshots) covered every flow.
  - The build caught one slip before review: the new strings had overwritten the staff password
    page's `account` namespace; they now live in `touristAccount`.
  - Fresh slice and security reviews (`docs/reviews/2026-12-06-0016-*.md`): slice 1 Critical, 3
    Major, 7 Minor; security no Critical to Medium, 1 confirmed Low, 2 likely Lows, 5 guardrails.
    Fixed: the first rates refresh after the merge would have been ignored (C1: the feed still has the
    stored USD, EUR, GBP time); `/account` counted as a staff page and stopped recording; a banned
    tourist could delete the account and start again clean (the guard is now `tourist_email()`);
    deleting now also clears Supabase Auth's own log of the account (best effort, warning if not);
    cookies cleared if the local sign out fails; the Sign in link's `next` drops credential keys;
    currency cards disabled while sending; tests for each. Spec amended: AC-1 (claims only), AC-13
    (role label and entity filter). After the fixes: unit 1206/1206, pgTAP 1275/1275 after
    `db:reset`, typecheck, lint, lint:rtl, format:check.
  - Owner answers the same day (Q29): the new privacy line on `/sign-in` approved; no fresh code
    before deleting an account. Commit and CI approved.
  - Owner reported S18 step 6 done ("Require current password" on) and a real sign in on
    leal.world tried (2026-12-06).
  - CI: the first run stopped at the e2e seed (`db-seed.mjs` still sent 3 sample rates, which the
    new `apply_fx_rates` refuses; it now sends all 31, with a unit test tying it to the currency
    list); the second failed one spec 0012 probe that compared the admin token's `amr` in order
    (Supabase orders it by time; now compared sorted); the third was green: e2e 54/54, pgTAP, checks.
    The repo went public for each run and private right after.
  - After the merge: the Supabase integration applied `20261206091325_account_settings` (CLI
    `migration list --linked`), Vercel deployed production, and leal.world serves `/sign-in` (EN and
    AR), redirects a signed out `/account` and `/bookings` to sign in, and the header shows "Sign in"
    without "Find a trip". The 28 new currencies show "temporarily unavailable" until the next hourly
    refresh at minute 25.
- **2026-12-06:** Browser console on leal.world (owner report), traced with Chrome's Issues list in a
  headless probe of the live pages:
  - Ours, fixed on `fix/console-warnings` (not committed): Sentry warned on every page that
    `beforeSendTransaction` is ignored with streamed spans (known since 2026-10-13: span URLs are
    filtered by `urlQueryParams`). It is replaced by `beforeSendSpan: scrubSpan` (client, server,
    edge): the span name and every address attribute lose tokens, contact details, and search text,
    a second line behind the deny list; unit tests. Zod 4's fast parser probes `new Function`, which
    the CSP (no `'unsafe-eval'`) refuses: caught, but reported as a CSP violation on the home and
    listing pages. `instrumentation-client.ts` sets `jitless` (browser only; the server keeps the fast
    parser). A local production build shows neither any more.
  - Not ours: the Turnstile frame's WOFF2, WebGL, WebGPU ("No available adapters"), and likely its
    Quirks Mode and deprecation notes. Chrome's "lazy-loaded images should have explicit dimensions"
    names three decorative, absolutely placed images (clouds, doodle) that already have width and
    height; left as they are.
- **2026-12-06:** Position 13 started on `pos/13-launch` (spec 0017, with the console fix above):
  - Owner answers: launch today regardless; the G3 wipe keeps only the admin login and what belongs
    to it, every other user goes (tourists too, replacing 2026-11-30); nothing on production is real;
    the §44 payment is the owner's card, refunded by an agency cancel.
  - `docs/launch-checklist.md`: the whole launch in order (optional phone run of brief §43 before the
    wipe, paid plans, wipe, live XPay, real listings, real payment, first day, freeze); it supersedes
    `docs/manual-test-guide.md`.
  - `scripts/g3/1-count.sql` (read only) and `scripts/g3/2-wipe.sql` (one transaction; keeps admins,
    destinations, site settings, rates, jobs, Vault; stops if no admin). Rehearsed on the local
    database with data in every wiped table: only kept rows remain, triggers back on, a second run
    is harmless, no admin means no change. Security review (`docs/reviews/2026-12-06-0017-security-review.md`):
    one High fixed (sign in log rows of deleted users survived a `not (...)` with a missing field, and
    the count hid it; now `is not true`), plus the Lows (rights check, lock timeout, stricter final
    check, `run_by`, rerun in one session, checklist run advice); rehearsed again, all pass.
  - Owner, later the same day: no staging (the current project is production for good; previews keep
    using it, never book or sign in on one); Vercel stays on Hobby at launch, risk accepted.
- **2026-12-06:** Position 13's PR merged and deployed ([PR #35](https://github.com/Moaz-Allam/Jawla/pull/35),
  squash `83eb6ff`, CI green on all three jobs; repo public for the run, private again right after;
  no migration). AC-1 checked on leal.world after the Vercel production build: no Sentry
  `beforeSendTransaction` warning and no CSP `eval` issue on `/`, `/ar`, `/trips`, `/sign-in` (the
  only console lines left come from Cloudflare's Turnstile frame). SEO research for position 15:
  `docs/research/2026-12-06-seo-research.md` (six owner decisions at its end).
- **2026-12-06:** Position 15 (SEO) started on `pos/15-seo`, in the worktree `D:/work/web/jawla-pos15`
  (another session works in the main folder). Spec 0018 written, **Proposed**, waiting for the
  owner's OK before code. Owner answers the same day: Arabic fields with a migration (`arabic_content`:
  Arabic title, summary, description on trips, Arabic name on destinations); no price markup on a trip
  with a mandatory extra cost; the "Book us on Leal" badge as its own slice after 15a; no `sameAs` yet.
  Correction: the duplicate host is `jawla-coral.vercel.app` (our production alias, 200), not
  `jawla.vercel.app` (someone else's "Jawla Player"); the research doc is corrected.
- **2026-12-06:** Spec 0018 OK'd by the owner ("ok"); status In Progress. Built in the worktree, not
  committed:
  - **Migration** `arabic_content` (applied to the local database only; pgTAP `140`, 26 checks; `020`
    pins the new anon columns). **It goes live on the cloud project the moment the PR merges**: the
    owner hears about it and approves before the merge, and before the preview check (previews share
    the production database).
  - **Structured data** on home, trip, destination, and agency pages (`src/lib/seo/json-ld.ts`,
    `<JsonLd>`, lint rule against raw HTML elsewhere). Sample markup from the builders passed the
    Schema Markup Validator with 0 errors and 0 warnings (home, trip, agency). The Rich Results Test
    needs a live URL: preview or production, after the migration is on the cloud.
  - **Arabic text** on the public surfaces (`tripText`, `destinationName`), `/ar` metadata, the admin
    trip editor's "Arabic (optional)" group, and the Arabic destination name in Admin → Destinations.
    The compare bar keeps the English title it stores in the browser (follow up).
  - **IndexNow**: `/indexnow-key.txt`, pings from `setTripStatus`, `updateTrip` (published), and
    `setAgencyDisabled`, production only.
  - **Agency page** visible breadcrumb; cover `sizes` matched to its 117.5rem box (AC-18).
  - `schema-dts` 2.1.0 pinned (devDependency); `INDEXNOW_KEY` in `.env.example`; `docs/seo-plan.md`.
  - Unit tests 1,253 pass; typecheck, lint, lint:rtl, format clean; local production build passes.
    New e2e journey `e2e/seo.spec.ts` (runs on GitHub Actions only). Existing e2e label lookups for
    "Summary", "What to expect", and the destination "Name" are now exact (the new Arabic labels
    contain them).
  - AC-18's PageSpeed run waits for a live trip page (the production sitemap lists none today).
- **2026-12-06:** Position 15's fresh slice and security reviews (`docs/reviews/2026-12-06-0018-*`):
  slice "Fix then merge" (0 critical, 5 major, 9 minor), security no confirmed vulnerability. All
  fixed or accepted on the same branch, not committed (each review's Fixes section): the rule 11 lint
  now covers every lint block and more raw HTML forms; the gallery tile and first related card no
  longer preload (the cover is the one preload, AC-18); tests for the IndexNow hooks, the Arabic
  destination name actions, and `<JsonLd>`; pgTAP 140 adds a tourist login and pins the exact audit
  rows (28 checks); the trip graph carries Leal's `Organization` for the offer's `seller`; a trip
  moved to another destination also pings the old destination page; Arabic fields need a letter and
  refuse direction override characters; `dbErrorCode` matches constraint names in the message first.
  Accepted: the trip breadcrumb stays hidden below `lg` (spec 0013 design; owner kept it) and a
  repeat status call pings again. Owner (2026-12-06): commit, PR, and CI now; `arabic_content` goes to
  the cloud project after CI is green and before the merge. Checks: typecheck, lint, lint:rtl, format clean; unit tests 89 files, 1,271 pass; pgTAP
  31 files, 1,303 pass (local Supabase, no reset). Production build not rerun after the fixes (CI
  builds).
- **2026-12-06:** Position 15 committed (`6f04b4a`) and PR [#36](https://github.com/Moaz-Allam/Jawla/pull/36)
  opened after a clean secret scan; repo public only for each CI run, private again right after. First
  run (`47680273927`): 54 of 55 e2e passed; `e2e/seo.spec.ts` saw the Arabic title on the English trip
  page because opening `/ar` sets next-intl's `NEXT_LOCALE` cookie, which redirects unprefixed paths
  to `/ar`. Fixed in the test (`7c8716c`, clears that cookie); second run (`47681673994`) green on all
  three jobs. Migration `arabic_content` applied to the cloud project with `npx supabase db push`
  (owner's choice: after CI, before the merge; dry run listed only it; history and a second dry run
  show up to date), so the merge's GitHub integration finds it applied. The PR preview is behind
  Vercel's login, so the Rich Results Test moves to production after the merge (a trip page with an
  offer needs the first real listing).
- **2026-12-06:** **PR #36 squash-merged to `main` (`7aec67b`)** at the owner's request ("do the pr
  merge! do anything that does not require me!"). On the merge commit: Vercel production deploy
  success, Supabase integration success (the migration was already applied), and CI green on all
  three jobs **while the repo was private** (Actions started on its own; earlier it did not, for
  billing). Owner steps done by Claude with the signed in Vercel CLI (the owner's "do anything"):
  `jawla-coral.vercel.app` now redirects to `leal.world` (308, the same setting as `www.leal.world`;
  path and query kept; curl check passed, AC-17). Before it, Vercel's request logs (Hobby keeps about
  an hour) showed the payment recheck job calling `leal.world` and nothing calling the old host; the
  XPay webhook and `fx_refresh_url` are recorded as `leal.world`. `INDEXNOW_KEY` (32 hex characters,
  new) added to Vercel **Production** only; it takes effect with the next production deploy (this
  docs PR's merge), then `/indexnow-key.txt` shows it. Live checks: home and `/ar` carry
  `Organization` and `WebSite` with `https://leal.world` URLs and canonicals; the Schema Markup
  Validator on both live URLs: 0 errors, 0 warnings. Production lists no trip, agency, or destination
  page yet, so the trip Rich Results Test and PageSpeed (AC-9, AC-18) wait for the first real listing;
  the keyless PageSpeed API was over its daily quota. The previous `main` run's failure (`83eb6ff`)
  was a one-off Google Fonts fetch in the build, green on its PR and on later runs. Spec 0018
  Accepted.
- **2026-12-06, gate G3 wipe done on production** (recorded here 2026-12-10; the owner asked Claude
  to do every step it could and confirmed the kept admin and the wipe in chat). Run through
  `npx supabase db query --linked`: `1-count.sql` before; `2-wipe.sql` at 13:07 UTC, committed
  (agencies 1, agency staff rows 1, other auth users 3, trips 2, departures 3, bookings 5, payments 3,
  refunds 1, settlements 1, and 45 audit entries not kept, all to 0; kept: the admin with its
  authenticator, 6 destinations, site settings, 31 rates, 5 database jobs, 3 Vault secrets; audit
  entry `system.prelaunch_wipe`); the 10 files under `media/trips/` removed with
  `supabase storage rm --linked`; `1-count.sql` after: every wiped and files row 0. Checklist §2
  (phone run in test mode) is moot: no test data was left; the 10 scenarios stay covered by CI.
- **2026-12-07:** Owner did Search Console (DNS TXT record added by Claude on Vercel DNS, verified),
  submitted the sitemap, requested indexing for `/` and `/ar`, and connected Ahrefs Free. Ahrefs
  Site Audit: health 100, 0 errors; warnings for Open Graph tags (no preview image), short
  descriptions, and short titles. Owner: "yess" to one fix PR. Built on `seo/share-image-meta`: the
  branded share image `/share-image.png` as the fallback in both metadata builders,
  `summary_large_image` cards, and longer titles and descriptions in English and Arabic (spec 0018 →
  Follow up: share image and meta copy). Typecheck, lint, lint:rtl, format clean; unit tests 90
  files, 1,274 pass; build lists `/share-image.png` as static. Owner approved the wording
  ("continue", 2026-12-07). Merged 2026-12-07 (PR #38, `da6c2af`, CI green; the first e2e run failed
  on the build's Google Fonts download, the rerun passed; no migration). Live 2026-12-07: every
  indexable page sends og:image and twitter:image `https://leal.world/share-image.png` (1200 by 630,
  `summary_large_image`) and the new titles and descriptions; the image is served as `image/png`
  from Vercel's cache. Only `/sign-in` (noindex, nofollow) has no Open Graph tags, as before.
- **2026-12-07:** Owner: the home hero's label pill ("Trips by local agencies across Egypt") should
  be transparent, "with a white border like the other pages". It now uses `Eyebrow` tone `dark`
  (no fill, white text, thin white outline), as the other pages' photo banners do, instead of
  `butter`; no blur, since `ui-rules.md` bans glassmorphism. Previewed on the live page at 390px and
  1440px, English and Arabic, before the change. Owner: no PR, commit to `main` and deploy.
- **2026-12-07:** After the Ahrefs audit's IndexNow notice, Claude submitted the 16 sitemap URLs to
  IndexNow once with the production key (HTTP 202 accepted). New trips ping IndexNow on publish
  (spec 0018); nothing else needs a manual submission.
- **2026-12-08:** Owner asked for showcase data on production ("be the admin", every destination
  with images, 2 agencies, 2 trips per destination, "keep a code to erase all of this later"; real
  and bookable while XPay is on test keys). Built `scripts/showcase/` (`data.mjs` content, `run.mjs`
  seed and erase through the Supabase CLI, two original logos), tested locally (seed, erase with
  `--with-destinations`, then seed, a fake paid booking, and erase: every row and file gone, other
  rows untouched, no trigger left off), then seeded production: 6 destination photos and Arabic
  names, 2 agencies with logos and 3 photos each, 12 published trips (6 featured) with 3 photos
  each, 324 departures over twelve weeks. Audit rows `system.showcase_seed` and
  `system.showcase_erase`. Photos are free Unsplash photos (credits in `data.mjs`). Checked live on
  leal.world (home, `/trips`, an agency, a trip, `/ar`; 1280px and 390px). On the Arabic pages the
  itinerary, inclusions, pickup text, agency tagline, and office stay English: only the trip title,
  summary, description, and destination name have Arabic fields. Departures run out after about
  twelve weeks (to early March 2027); erase and seed again to refresh them.
- **2026-12-10:** Owner's customer feedback list (9 items, pasted twice; the first paste was lost)
  and four answers (slogan = the existing tagline; lock name, email, and nationality; cancellation
  requests from the email link, the booking browser, or the account; the Reserve box shows the total).
  Spec 0019 written and built on `feat/customer-requests-0019`: hero without flowers, the tagline
  under the logo, destinations right after the hero as box cards, no summary or seat counts on cards,
  no seat counts on the trip and compare pages (the public departures API keeps them, e2e reads them
  there), the gallery collage back at the top of the trip page, the light blue Reserve box at the top
  of the booking card (the sheet's sticky foot on phones), saved checkout details for signed in
  tourists (new table `tourist_details`; email always the account's; name and nationality read only
  once saved; Settings "Your details"), and cancellation requests (new table
  `cancellation_requests`, writers in `api`, a trigger closing them when the booking is cancelled,
  booking page card with support, admin list, decline form, and the cancel panel prefilled; team
  alert email). Migration `20261210105205_customer_requests` goes live with the merge (no cloud
  prerequisite). Local: pgTAP 32 files and 1,359 pass, unit tests 92 files and 1,314 pass, typecheck,
  lint, lint:rtl, format, and build clean. Rule 9 text changed with the owner's answer (view, and ask
  to cancel). [PR #40](https://github.com/Moaz-Allam/Jawla/pull/40): CI started with the repo private
  (the owner: "run the e2e on github"). First run: typecheck, lint, unit, build, and pgTAP green; e2e
  52 passed, 6 failed, all in test selectors (an ambiguous "Save" button, `article` matching related
  trip cards, two Arabic seat checks missed, the confirmed booking still listed in the bookings
  table). Fresh slice and security reviews (`docs/reviews/2026-12-10-0019-*.md`) and their fixes in
  a second commit: confirming a request counts from its arrival (Terms 16.5; `api.admin_cancel_booking`
  replaced with that one change), a neutral cancel reason (the tourist's words stayed in the audit
  log), both request writers service role only, `via` `link` / `browser` / `account` with a caution
  on link requests, plain text reasons and notes (no control or bidi characters), the decline locking
  the booking first, requests closing on COMPLETED, the settlements page marking open requests, the
  privacy policy naming the saved details and the reason, the 14px tagline, no seat count in the hold
  refusal, "live availability" copy. pgTAP 32 files and 1,374 pass.
  Owner answers the same day: privacy wording approved; "yes build it" for the tourist email (a
  request sent with the booking link emails the booking's lead email: nothing changes until the team
  reviews it, "if you didn't, message us on WhatsApp so we can keep your booking", the booking link,
  never the reason; none for the browser that booked or the account); deploy order: the recommended
  one, the migration first. Second CI run: e2e 56 passed, 2 failed (a Reserve box locator; the
  decline's success notice unmounts with its form, so the test checks the decided request); third
  run (`48556285675`) green on all three jobs, e2e 58 passed. The notice email in a fourth commit,
  CI green. Migration `customer_requests` applied to the cloud project with `npx supabase db push`
  before the merge (dry run listed only it), so the merge's GitHub integration finds it applied.
  **PR #40 merged to `main` 2026-12-10** (owner: "merge"); production checked (public pages 200,
  no seat counts, the new privacy text, no production errors).
  Owner's second round the same day ("u do not have to review ... just fix and deploy"), on
  `fix/customer-feedback-round-2`: a 3 word header slogan ("Trusted Egypt trips"), the home
  destinations in one scrolling row, no flowers anywhere (`Eyebrow` text only, `sparkle.svg`
  removed), the trip page title beside the booking card from 1024px with the prices moved from the
  price card into the top of the booking card (phones keep them under the title, plain), and "More
  trips" at the trip page's width. No migration; spec 0019 Decisions "Second round". PR #41 merged
  2026-12-10 (CI green, e2e 58 passed) and checked live. Third round (owner, same day): the
  destinations row without a scrollbar, with previous and next arrow buttons (`ScrollRow`); no price
  block at the top of the booking card, so each travelers row carries its price per person (rule 2:
  the child price stays visible); the header Menu back below 1280px (`SiteMenu`, in the place of the
  phone search icon, measured on the live site at 390px first: 9px were free beside the search
  icon on trip pages). PR #42 merged 2026-12-10 (CI green) and checked live.
- **2026-12-10, spec 0020** (owner: "automatic login after first reservation and save the info for
  later reservations", land on the homepage, "Explore destinations" with no confirmed trips; "do pr
  checks and reviews for it"). Automatic sign in from the typed email was declined as unsafe (anyone
  could type someone else's address, rule 9); the owner chose a "Sign in and save my details" button
  in the confirmation email, once only, 1 hour, the usual sign in unchanged ("this does not prevent
  them from registering"), landing home for this sign in only, and the Explore button on both My
  bookings and Settings. Our own HMAC link, since Supabase links expire with the code after 10
  minutes; migration `booking_sign_in_link` (`public.booking_link_uses`,
  `api.use_booking_sign_in_link`, service role only) makes it work once; no owner step (the
  migration goes live with the merge and needs nothing first). The G3 wipe and the showcase erase
  include the new table. Branch `feat/sign-in-from-confirmation-email`, PR #43. Fresh reviews
  (`docs/reviews/2026-12-10-0020-*.md`): the security review found login CSRF (major: a link
  someone sends you signed you in to their account, and since spec 0019 checkout books with the
  account email); fixed by naming the email on the page and refusing a device signed in with another
  email; also the token moves into an httpOnly cookie (`/sign-in/open`), unreadable session claims
  are refused, used links count, saved name and nationality are kept as at checkout. CI: the e2e job
  pinned to `ubuntu-24.04` (owner yes): the ubuntu-latest image 20261207 lists only Microsoft's apt
  repository, so `playwright install --with-deps` failed. PR #43 merged 2026-12-10 (CI green); the
  migration is on the cloud project (Supabase GitHub integration) and the open route was checked
  live with a made up token (cookie cleared, no referrer, the expired notice).
- **2026-12-11, spec 0021** (owner: "continue then", after the recommendation on the two open calls
  from spec 0020): the "Send code" email carries the code only; its one tap link had the same login
  CSRF gap and cannot name the account before it is spent. `/bookings/sign-in` stays for links sent
  before (10 minutes) and only points to the code; `SignInLink` and `method: "link"` are gone. No
  notice email after a confirmation email sign in (Settings has "Sign out everywhere"). No migration.
  Branch `fix/code-email-without-link`.
- **2026-12-11, spec 0022** (owner: "create with me another spec for customer reviews and comments
  on trips and agencies"; decisions in two rounds, spec accepted the same day). Completed bookings
  review (1 to 5 stars and a comment, one per booking) from the booking page however it opens; shown
  at once, an admin hides with a reason; one agency reply each; "Mona H."; one request email after
  the trip; ratings on the trip and agency pages, trip cards, the comparison, and Google stars
  (`aggregateRating` on offer trips); edit or delete for 30 days. Rule 9 and the SEO rule amended.
  Branch `feat/customer-reviews`: migration `customer_reviews` (`reviews`, `review_replies`,
  `review_requests`, the `reviews_enabled` switch, off by default; `api` functions only; pg_cron
  `send-review-requests` at minute 40, URL from `reconcile_url`, so no owner step before the merge),
  pgTAP `170` (101 assertions), the actions, the cron route and email, the pages, unit tests, and
  the e2e journey `e2e/customer-reviews.spec.ts` (reviews on for the whole e2e run, set in global
  setup, since journeys run in parallel). The
  owner turns reviews on after G3 (`docs/launch-checklist.md` §7 step 5). Build notes in the spec;
  the Terms (§29) and Privacy (§11) reviews paragraphs are in, wording owner approved 2026-12-11.
  Merged 2026-12-12 (PR #45, CI green; two fixes on the way: the switch read filtered on `id`, which
  anon cannot select, and the e2e "Reviews" region match). The review fixes that were still
  uncommitted then moved to `fix/customer-reviews-followups` with migration
  `customer_reviews_followups` (the applied migration is never edited): a stricter contact rule,
  3 reviews per booking in all, a write rate limit per opened booking, an alert on edits and
  replies, public reads only for public trips, admin list by latest activity.
- **2026-12-11, agency self service** (owner: "give them all access" plus "an option to make seat
  count inf"; no spec, "just edit merge and deploy right away"; then "ignore CI just deploy"):
  agency logins edit their profile text, create and publish their trips live at once, upload trip
  media, and add, change, and cancel departures; per trip unlimited seats; an admin's unpublish hides
  a trip from its agency. Owner answers: unlimited per trip; live at once, admin can hide or remove;
  the Verified mark stays on a rename (audited); any departure may be cancelled; verification stays
  admin only and no verification document is required in the portal. PR #46 merged before CI and
  reviews (owner's choice); its e2e then failed on 4 tests (renamed button, heading clash), fixed on
  `fix/agency-self-service-review`. Fresh reviews (`docs/reviews/2026-12-11-agency-self-service-*.md`)
  found trip text without the contact rule (rule 3) and a cancelled departure that could strand a
  paid tourist; both fixed in migration `agency_self_service_fixes` (contact rule on trip text for
  every caller; bookings on cancelled departures never complete or pay out, admins cancel and refund
  them at any time from a list on the bookings page; 20 drafts per agency), plus the minor items.
  Open: Arabic text of the reused admin editor (English fallback); an admin alert when a verified
  agency renames itself; a scheduled sweep of unused trip uploads; rate limits on agency writes.
- **2026-12-12, Sentry clean up** (owner: "fix all of the open Jawla errors in Sentry"): every open
  issue was from `next dev` on the owner's machine, none from production. JAWLA-5 ("The destination
  stream closed early", POST `/admin/trips/[id]`): deleting a draft re-rendered the deleted trip's
  page while the panel's client navigation cut the response off; `deleteTrip` now redirects to the
  caller's trip list (`/admin/trips` or `/portal/trips`) itself. JAWLA-3 (Turbopack dev hot reload
  "No link element found for chunk ….css"): ignored by the browser Sentry client
  (`sentryIgnoreErrors` in `sentry.shared.ts`). JAWLA-N and JAWLA-P (`reserveButton is not
  defined`): an unsaved local edit from 2026-12-05, already gone from the tree. PR #48 merged
  2026-12-12 (CI green, no migration); all four issues resolved in Sentry.
- **2026-12-21, owner feedback round** (11 items, no spec; merged 2026-12-21 in PR #60):
  the draft and legal review notes are gone from Terms and Privacy (with the "confirm before
  publication" sentences that went with them); a new page `/cancellation-policy` (Cancellation and
  Refund Policy) repeats Terms sections 16, 17, 18, 20, and 21 word for word, linked from every
  footer and in the sitemap; search folds Arabic letter forms and harakat and matches the Arabic
  trip, destination, and agency names; a suggestions list under every search box (destinations,
  trips, agencies, from the cached `/api/search/suggestions`); the date and travelers picked on a
  trip page survive a language switch (sessionStorage); the home page's value proposition and a
  shorter hero; the trip page's "Transportation and meeting point" section (departure location,
  transportation to and at the destination, meeting point with a Google Maps link, departure
  time); per trip audience (adults, families, solo, couples, groups) and minimum age, which hides
  children in the picker and refuses them in `startCheckout`; Arabic plurals for minutes and
  wording fixes. Migration `trip_transport_and_audience` (6 trip columns, the contact rule on the 3
  new texts, a Google Maps only link check). The compare page gained "Departure location" and
  "Suitable for" rows and the transport details under "Transportation" ("Pickup" now reads "Meeting
  point"); the editor's new fields have Arabic labels (the rest of the editor still falls back to
  English). Owner answers: the map stays a pasted link (no place picker, no Maps key); any Google
  Maps link is accepted, risk accepted for the pilot that a place page shows the agency's phone
  (admins remove a bad link); merge after CI is green. Live read only checks on `leal.world` after
  the merge passed (legal pages, footer link, hero, suggestions, Arabic search, picker across a
  language switch, transport section, compare rows, Arabic plurals). The e2e run on `main` then
  failed 3 tests, fixed on the same branch: the editor's "Destination" label now also matches the
  two transport fields (exact match), the Arabic checkout step starts from the 2 adults kept from
  English, and the stale rates check rebuilds the cached trip page with a staff change (the old pass
  relied on the other worker's timing). The browser also drops a carried rate past the 3 day limit,
  so a cached page never shows one (AC-23). The follow up's own run found two more: the hero search
  is now a combobox (the test looked for a searchbox), and the date picker started from the cached
  page's seats, so a date sold out since the page was built did not say so; it now reads live seats
  once on open (one small API call per trip page view; holds always checked the database).
- **2026-12-21, spec 0024 (a price per date) and spec 0025 (optional activities and notes)** (one
  branch, merged 2026-12-21 in PR #63, CI green, after fresh slice and security reviews and their
  fixes; both migrations live with the merge). 0024: a date may carry its own adult and
  child price (Departures panel, admin and portal); a date without one follows the trip price,
  including later changes; bookings keep the prices they were held at; cards, the price filter and
  sort, the trip page, Compare, and the JSON-LD offer use the lowest open date's price with "From"
  when open dates differ (`AggregateOffer`); each date chip shows its price when dates differ.
  Migration `date_prices` (two `departures` columns, `private.date_prices`, both conflict checks,
  the hold and booking guard at the date's price, `api.trip_price_ranges`). 0025 (owner sent a
  screenshot; built on the assistant's assumptions, listed in the spec): an itinerary step can be an
  optional activity with a price per person paid on the day (never online, never in a total), and up
  to 5 highlighted notes ("Good to know"). Migration `optional_activities_and_notes`. Both
  migrations go live with the merge. Checked locally: pgTAP (new 184, 185), unit tests, typecheck,
  lint, and the trip page, card, and offer in a browser against the local database; the e2e
  `date-prices.spec.ts` (needs a staff sign in) passed on CI. Owner 2026-12-21: "From" stays on open
  dates (a sold out cheapest date may show for up to the cache hour; checkout charges the real price).
- **2026-12-22, new destinations and spec 0026 (destination photo credits)**: the owner asked for ten
  destinations with photos. Aswan already existed; the other nine (Wadi Degla Protected Area,
  Bahariya Oasis, Valley of the Whales, Ras Sedr, Ain Sokhna, Sharm El Sheikh, Nuweiba, Port Said,
  Alexandria, with Arabic names) were added to production the same day with the Supabase connector at
  the owner's request (`destination.created` audit entries, no actor). Photos: openly licensed
  Wikimedia Commons files that ask for author and licence, so the owner chose a small credit over
  the photo. Branch `claude/destination-photo-credits-1797946167`: migration
  `destination_image_credit`, `PhotoCredit`, the admin credit form, and `npm run
  destinations:photos` (`scripts/destination-photos/`), which the owner runs with `--production`
  after the merge (this session's network cannot reach Commons images or the storage write).
  Checked locally: pgTAP 186 and the full suite, unit tests, typecheck, lint, and the destination
  page in English and Arabic. Photos were chosen from Commons ratings and descriptions without seeing
  most of them (Commons refused this session's image requests): check each page after the run and
  replace any weak photo in Admin → Destinations.
- **Next:** the owner's launch steps in `docs/launch-checklist.md` (G3); re-run the Ahrefs Site
  Audit to clear the fixed warnings; with the first real listings, the owner's `docs/seo-plan.md` §1
  steps 3 (trip pages), 4 (Bing), and 8 (Arabic text), then the trip page Rich Results Test and
  PageSpeed (AC-9, AC-18). Follow ups: the compare bar's stored English title; the "Book us on Leal"
  agency badge slice (15b, owner decision 4).

  Open owner calls: Q28 b to d (tourist sign-in hardening; the link gap of spec 0012 I1 is closed by
  spec 0021), and S2/Q27 (audit agency reads of tourist contacts, or accept for the pilot). Each new
  preview branch needs its hostname on the Turnstile widget (free plan: 10).
- **2026-12-22, spec 0028 (agency payout details)**: owner (voice call): a required step in the agency
  portal for an InstaPay, Vodafone Cash, wallet, or other account to pay settlements to. Branch
  `claude/agency-payout-details`, migration `agency_payout_details`. Built during the freeze at the
  owner's request; the merge (which applies the migration) waits for the owner's yes.
- **2026-12-23, spec 0029 (saved cards and an optional password for tourists)**: owner (voice call): both in
  one spec, one after the other, with the full workflow. Branch `claude/saved-cards-and-password`,
  migrations `tourist_password` and `saved_cards`. Saved cards ship **switched off** (`SAVED_CARDS` empty):
  how XPay keeps a card is partly assumed (spec 0029's table), so the owner runs `npm run
  xpay:saved-cards` with a test key first. The merge (which applies both migrations) waits for the
  owner's yes, after they see the screens.

- **2026-12-23, customer count on the admin Overview**: owner: "How many customers we have ... get this
  number inside the dashboard". Branch `claude/admin-customer-count`, migration
  `admin_customer_counts` (one read only, admin only function; numbers only). Two all time numbers in
  their own section, outside the period bar: **Signed up** (tourist accounts with a confirmed email) and
  **Paid for a booking** (one per lead email, the same test as the Analytics page's repeat customers;
  guests count here, and the card says how many have no account). The merge, which applies the
  migration, waits for the owner's yes after they see the screen.

- **2026-12-12 (branch `claude/practical-darwin-o33jzr`, on `claude/modest-volta-g7bkpj`):**
  migration `cancellation_requests_fk_indexes` (Supabase performance advisor: indexes for
  `requester_user_id` and `decided_by`; pgTAP plan 71 → 73; goes live with its merge). **Media on
  Cloudflare R2** (owner request; spec 0027 In Progress): bucket `leal-media` created through the
  Cloudflare API with the owner's token, all 64 files copied under the same keys (checked by size,
  type, and MD5; no database path changed), public at
  `https://pub-c0ef702e6d6e4d5ab6185508ecdc6856.r2.dev` (`leal.world` is not on Cloudflare DNS, so no
  custom domain yet), CORS for `leal.world`. Code: migration `media_on_r2` (the ledger
  `private.media_objects` replaces the `storage.objects` checks; reserve, confirm, release functions
  in `api`; the nine media storage policies dropped), the R2 doors `src/lib/storage/r2-location.ts`
  and `r2.ts`, signed browser uploads, `NEXT_PUBLIC_MEDIA_BASE_URL` for reads and the CSP, local
  Supabase Storage's S3 endpoint as the stand-in for dev, CI, and e2e, `showcase` and G3 scripts on
  R2. Checks: unit (1382), pgTAP (1487), lint, typecheck, format. e2e in the cloud session: 43 passed
  (every upload: agency photo, portal logo and photo, destination image), 18 failed, all waiting for a
  Turnstile token (that session's network blocks challenges.cloudflare.com); GitHub Actions runs
  them on the PR. Showcase seed and erase, and the G3 wipe (rolled back), checked locally. Not merged; nothing applied to the
  cloud project. **Owner, before the merge:** an R2 API token (Object Read & Write, `leal-media`) and
  the five Vercel variables (spec 0027 → Owner steps), then a fresh security review, and the copy
  re-run for files uploaded since. The verification bucket stays in Supabase Storage.
  **Same day, reviews and fixes** (`docs/reviews/2026-12-12-0027-security-review.md`,
  `…-slice-review.md`; commit 03ffc80): one Medium (a discard released a reservation while its upload
  URL still worked, so unlimited untracked files) and four Lows, plus the slice review's Major (no
  test of cross-agency releases) and minors, all fixed: a 30 minute hold before any release, URLs of
  5 minutes that sign `If-None-Match: *` (bucket CORS updated, checked with a real preflight), no
  confirmation of a file with `Content-Encoding` or `Content-Disposition`, row locks between guards
  and releases (checked in two sessions, both orders), admins and agencies sweep before uploads,
  signed R2 addresses scrubbed from Sentry and PostHog. All 64 files checked from the public address
  (status, type, size, SHA-256 against the Supabase originals); the Supabase bucket still holds the
  same 64 (newest 2026-12-11). Checks: unit 1394, pgTAP 1498, lint, typecheck, format, and **e2e 61
  of 61** (Turnstile reachable; this cloud session needs `NODE_USE_ENV_PROXY=1` so the Next server's
  `fetch` uses the proxy). Left for the owner: the R2 token and the five Vercel variables, then the
  merge (spec 0027 → Owner steps).
  **Same day, main merged in and draft PR #53** (owner: merge main, re-run the checks, open a draft,
  do not merge): main at 3f2aa12 (customer reviews, next 16.5.1, zod 4.6.7) merged in commit 4e011de;
  conflicts in `AGENTS.md`, `src/lib/trips/actions.ts` and its delete test (R2 folder release kept),
  pgTAP 005 (both function lists), and `database.types.ts` (regenerated). Checks after the merge:
  unit 1431, pgTAP 1629, e2e 62 of 62, lint, typecheck, format. PR #53's GitHub checks started on the
  private repo; its Vercel preview built without the R2 variables. Not merged: the merge waits for the
  owner's yes, after the R2 token and the five Vercel variables.

- **2026-12-28, spec 0031 (one standard trip listing)**: owner asked for complete, uniform trip pages (what to
  bring, sentences instead of words, real trip photos, group trips, a form of follow up questions, a grader),
  then chose all four recommended options and lifted the `main` freeze for it. Built on
  `feat/standard-trips` (migration `20261228100000_standard_trips`, pgTAP 195, `e2e/trip-form.spec.ts`), merged
  in PR #80 the same day once CI was green (owner: "after green merge"); the migration went live with it. Checked in a real browser at 390px and 1280px, English and Arabic, from an empty form to a paid test
  booking; 11 problems found and fixed on the way. Checks: unit, pgTAP, lint, RTL, types, format, and the build
  pass locally, and e2e on GitHub Actions (public for the run only). Fresh slice and security
  reviews followed the same day (next entry). The unmerged branch `claude/activities-db` (its own spec 0030, migration `20261227150000`)
  overlaps with the activity list here: it must be reworked or dropped, not merged as it is.

- **2026-12-28, spec 0031 review fixes** (branch `fix/standard-trips-review`, migration
  `standard_trips_review_fixes`, pgTAP 196): fresh security and slice reviews confirmed 11 problems in the merged
  code; the owner asked for all of them to be fixed. The list is in the spec, "After the reviews". Also from the
  owner: the drive in hours and minutes (used for every length in the form). Merged in PR #81 the same day (owner:
  "merge it after green and deploy"), after unit, pgTAP, the build, and e2e passed on GitHub Actions (public for the
  run only). Checked after it: the migration on the cloud project, the new Hostinger build, the public pages in both
  languages, and no new Sentry errors. The 23 smaller findings were then checked one by one: each has its fix in the
  live code. An old trip moved to the form (flyers, photos, admin approval, dates) was walked through locally the
  same day and works. Open: somebody who knows the places should read the texts in Admin → Trip lists once.
- **2026-12-28, new app icon** (owner's file, "from now on"): the coral replaces the two arcs in the browser tab,
  the home screen icon, the structured data logo, and the share image (`context/ui-tokens.md` → Logo).
- **2026-12-29:** Brand identity on the customer pages (owner; no spec, no migration, no new dependency),
  on `feat/brand-identity`. Text on Home, About, Contact, Destinations, the lists'
  intros, and the footer follows the owner's brand PDF (phases 1 to 5) in both languages, with the slogan
  "Meet Egypt, As Promised" (Arabic, the assistant's wording, for the owner to approve: "تعرّف على مصر، كما
  وعدناك"). Colours follow the owner's six main colours (`ui-tokens.md`). About, Contact, and the footer show
  the owner's own Sinai photos (`src/config/brand-photos.ts`). Left as they were: checkout, booking, account,
  and email wording, and the legal pages. Then every template photo was
  replaced (owner, the same day): Sinai photos on pages, a plain brand colour for a destination or an agency
  without a photo (tracker S17). The slogan under the logo is 11px on phones.
  Owner 2026-12-30: the home trips section is titled "Featured trips", and the line under the home title is the
  owner's own ("Compare local trips, discover exactly what's included, ..."). Merged in PR #84 the same day.
- **2026-12-30:** Spec 0033 (custom trips: a signed in customer asks, agencies send offers, one is booked) written
  and accepted by the owner, `docs/specs/0033-custom-trips/`, on `feat/custom-trips`. Cross checked by a second
  model (21 gaps, all fixed in the spec). No code yet. Next: slice A (ask and receive) with `/develop`.
- **2026-12-30:** Spec 0033 slice A (ask and receive) built on `feat/custom-trips`, merged the same day (PR #89): migration
  `custom_trip_requests`, `/custom-trips` and `/custom-trips/new`, portal Custom trips and "Places we work in", the
  switch on `/admin/home` (starts off). Local: pgTAP 2252, unit 1909, typecheck, lint, format, and build pass;
  checked in the browser at 390px in English and Arabic. The end to end test comes with slice D (task 14).
  Fresh slice and security reviews the same day: no critical or high finding, fixed on the branch (pgTAP 2279, unit
  1920). Renumbered from 0032 to 0033 with migration `20261231100000`, because promo codes (PR 88) keep 0032 and
  merge first. Owner 2026-12-30: promo codes apply to custom trips; slice C follows `promo-codes.md` beside the spec.
  Slice A is PR #89, brought up to date with promo codes after PR #88 merged (2026-12-30).
- **2026-12-30:** Spec 0033 slice B (offer and compare) built on `feat/custom-trips-offers`, merged the same day (PR #91, migration live): migration
  `custom_trip_offers`, the standard form for offers on `/portal/custom-trips/<request>`, photos, sending, changing, and
  taking back; cards and the full view on `/custom-trips`. The switch stays off; there is no booking until slice C.
  Checked in the browser at 390px in English and Arabic and on a wide screen. Fresh slice and security reviews the same
  day, their fixes on the branch: an agency could take another one's photo folder by choosing a trip's id, a closing
  time told of other offers, requests of 12 nights or more and places without listed stops could not be answered, the
  form started over during the first upload, and the G3 wipe did not know the new tables. pgTAP 2489, unit 2025. Left
  as it is: a photo's size is what the uploader's browser reports, as for trips.
- **2026-12-30:** Spec 0033 slice C (book and pay) built on `feat/custom-trips-booking`, merged the same day (PR #93, CI green, migration live): migration
  `custom_trip_bookings` (private trips, one price for a group, Book, booked with the payment, finishing, the hourly job),
  the checkout and booking pages, My bookings, the portal's booked list and page, and the admin's booking page. Checked in
  the browser: an offer that changed while it was read, another offer during a checkout, paying, the full trip in
  Arabic, the portal at 390px, the admin on a wide screen. Fresh slice and security reviews the same day, fixed on
  the branch: the winning agency could empty the trip it had just been paid for by taking its offer back before the
  offers were deleted; a cancel ignored a payment whose hold had ended; `showcase:erase` failed on a booked custom
  trip (tried locally after the fix); the audit log did not name who booked; promo codes on custom trips were hardly
  tested. pgTAP 2636. The switch stays off. Open for the owner: whether promo codes need a largest discount on custom
  trips.
- **2026-12-30:** Spec 0033 slice D (tell and open) built on `feat/custom-trips-tell`, merged the same day (PR #94, CI green, migration live): migration
  `custom_trip_emails` (who is emailed next, daily caps, the morning summary, the admin's list and removal), emails to
  agencies in both languages and to travelers in theirs, sign in codes 30 a day instead of 50, Admin → Custom trips,
  the ways in from home, the trips list, and the account menu (only while the switch is on), a privacy paragraph in both
  languages, three counting events, and the first end to end test of custom trips. Checked in the browser at 390px:
  the whole journey in Arabic up to the paid booking, the agency's page, the admin's list and a removal. Fresh slice and
  security reviews the same day, fixed on the branch: one address the provider refuses stopped every email to agencies
  and used up the day's cap; a run sent faster than Resend allows; an agency that keeps changing offers could use up the
  travelers' emails; an admin could remove a draft; an offer's id reached PostHog in the page address; the privacy text
  said too little about sent emails and booked requests; a locator of the end to end test matched twice. pgTAP 2727,
  unit 2108. The custom trips journeys then ran in full on GitHub Actions for the first time (all 79 end to end
  tests passed); an earlier run had stopped in their setup, which sent two SQL statements in one call. The switch stays off.
  Next: the owner tries it with one agency in **test** and turns it **on**.
- **2026-12-30:** Spec 0034 (trip form changes and add-ons, owner voice call): travel time off the public form (kept for
  offers), typed activities an admin approves, two prices per activity (Egyptians and everyone else), add-ons paid online
  at checkout with each traveler priced by their own nationality, both ways to join with a hotel pickup, date prices in
  the Pricing step on drafts, Terms v1.5 section 10.2. Built on `claude/trip-form-activity-prices`, migration
  `20261231140000_trip_form_add_ons` (PR #95), merged after slice D with its `guard_bookings` change ported.
- **2026-12-31:** Spec 0038 (trip chat helper) built on `claude/trip-chat-helper` (owner: build at once, no more model
  tests, freeze lifted for it; replaces the same day's "buttons only"). An agency pastes its trip in one message; Workers
  AI proposes answers with the words they came from; the agency confirms, prices one by one; then the form's rules ask for
  the rest. No migration. Off until `TRIP_HELPER` is set (S21). Not verified: the real model on the form after spec 0035.
- **2026-12-31:** Spec 0038 merged (PR #100) and live for admins. The owner tried it and changed it the same day: answers go
  into the form at once with no approvals, the preview at the end is the check, and it looks and moves like any chat. Built on
  `claude/trip-chat-ui`, merged the same day (PR #102, CI green), live. It also fixes the guide language and the stop that the try missed. The stop is not verified on
  the real model.

## Blockers

- ✅ **GitHub Actions** runs again since 2026-11-29: the repository is public (owner), so Actions is free.
  Before that it failed to start on the private repo (2026-11-07 to 11-11, and again from 2026-11-20:
  "recent account payments have failed or your spending limit needs to be increased"). Making the repo
  private again brings that back unless billing is fixed.
- **Supabase connector** refuses project Jawla with a permission error (2026-11-29): no advisors or logs
  through it until the owner reconnects it with the account that owns the Jawla org. The CLI works.
- ✅ `api` exposed on the cloud project (2026-10-09). `jawla-staging` must expose it too at G3.
- **Supabase CLI account:** the CLI on this machine is shared with another project (alqafila); check
  `npx supabase projects list` shows Jawla before any `db push`. On 2026-10-10 it listed only
  alqafila again; the owner signed it back in the same day. On 2026-11-19 it lists Jawla, linked.
- ✅ `APP_HMAC_SECRET`, `TURNSTILE_SECRET_KEY`, `NEXT_PUBLIC_TURNSTILE_SITE_KEY` in Vercel (Production and
  Preview, 2026-10-10). Turnstile widget hostnames: `jawla-coral.vercel.app` (and `leal.world` once attached) plus each preview branch
  hostname that needs Reserve Now.
- **Owner steps for position 01 (cloud project):** ✅ both migrations applied. ✅ First admin created
  and signs in (AC-15). ✅ Public sign up off: probe on 2026-10-08 returned `422 signup_disabled`
  (AC-3). ☐ **Minimum password length 12**: Supabase dashboard → Authentication → Sign In /
  Providers → **Email** provider panel → "Minimum password length" (cloud default is 6; the app's own
  forms already require 12). In the same panel leave "Require current password" off until the app
  sends `current_password` (G1 item below), or password changes break.
- **G1 security agenda (from the 2026-10-08 reviews, `docs/reviews/`):** turn on Supabase's
  "Require current password" for password changes (Email provider setting; the app then passes
  `current_password` to `updateUser`) and `secure_password_change` once email exists (position 05); revoke a user's sessions when an admin
  issues a temporary password; ban sync ordering under concurrent enable/disable; orphaned auth user
  runbook; tests for secret key paths in server actions (orphan cleanup, ban retry, mark clearing),
  a two session last admin race, a disabled admin's valid token, a JWT without `sub`; Auth CAPTCHA
  (Turnstile, S10) against sign in and OTP email enumeration; per IP limit shared by the current
  password check and audit flooding (both with Q23). Position 05: Auth SMTP opens `/recover` and
  magic links outside the app's flow. Position 10: `audit_actor_unknown` for signed in non staff.
  From the 02a reviews: ~~full CSP (`img-src`, `media-src`) on top of the anti framing headers~~ done at G1 2026-10-11; audit
  edits to inclusions, itinerary, pickup, and texts of published trips (spec change, owner); cache or
  rate limit the public trip page; `moveTripMedia` deadlock between two admins; `nosniff` on the
  cloud Storage domain; pgTAP `013` cold start flake if it shows up in CI.

- **G2 review follow-ups (2026-11-30, `docs/reviews/2026-11-30-g2-*`):** before G3 and live XPay:
  S1, a refund XPay reports as failed (or a dashboard refund that later fails) leaves refund and
  payment `REFUND_PENDING` forever and the held settlement unreleasable; fix in `apply_refund_result`
  (adopt a full provider refund once ours is known failed) or a server re-request path. Before G3: an
  admin only, audited booking link revoke (S3, R9). Later: count failed checkout cookie checks (S4);
  record the full refund override and maybe the tourist's request time (S5); warn or hash the cancel
  reason in the audit log (S6); `private.refund_percent` with a pgTAP boundary test (R5).
- **Top risk:** payments. Provider is now **XPay** (Individual track: national ID + payout account,
  no company registration). Before relying on it the owner confirms with XPay that an individual
  account may collect money that belongs to agencies (marketplace), plus fees, payout timing, and
  live refunds through the API. That is also a legal and tax question for the owner.
- **Accepted pilot risks, admin two step login (spec 0011, owner 2026-11-29):** (1) first setup race:
  until an admin finishes setup, whoever holds their password can set up first (kept small by the
  owner setting up right after deploy and by temporary passwords changing at first sign in); (2) the
  code check is rate limited per IP address, not per account, so someone who already has the password
  and many addresses could guess codes slowly (a per account limit through a Supabase MFA verification
  hook is a follow-up, G2 review L2: about 15 tries a minute per address, roughly 6.5 % a day for
  one address); (3) ~~an `aal2` token outliving a reset~~ closed by the G2 review fix (C1); an `aal2`
  session still has no maximum age (follow-up); (4) found at AC-0: Supabase accepts the same code
  again within its 30 second step, so a code seen over a shoulder works for about 30 seconds.
  **Runbook after a suspected admin compromise:** disable the admin's staff row first (it cuts every
  request at once), then run `admin:reset-two-step`, then issue a temporary password; the reset alone
  does not change the password, so whoever knows it could set up first (follow-up: a reset option
  that issues a temporary password). If the script stops at the audit step, run it again before the
  admin signs in again.
- Pre-launch, PR previews and production share the Jawla DB (owner decision). Everything in it is
  test data until gate G3, which wipes it and creates staging. No real data may enter it before G3.
- Free plans (owner decision): upgrade to paid at G3, then turn on Supabase Auth "leaked password
  protection" (HaveIBeenPwned check; Pro plan only, flagged by the cloud advisor 2026-10-08). The 7-day pause **already happened once**
  (found 2026-10-07): if the DB idles a week again, previews and prod lose their database until
  restored. Vercel Hobby's terms are non-commercial.
- **Schedule:** target schedule 2 (06b, 08a, 07, and 09 by 2026-11-16) was missed; only 06b landed.
  Target schedule 3 (owner 2026-11-19): 08a by 11-20, 07 by 11-22, 09 by 11-24. Every position must stay
  thin; if a date is at risk, cut 09, then 08b, early rather than late.

## Decision log

Newest first. **Owner** = decided by the owner (chat or brief). **Default** = chosen by Claude, in force
until the owner overrides it (ratifying spec 0001 ratifies the scaffold defaults).

| Date | Decision | By | Where |
|---|---|---|---|
| 2026-12-31 | **Security dependency update, second round (Hostinger's scan: 9 findings, none high; `npm audit` and OSV matched 5, in glob 13 and minimatch 10, build and lint tooling only):** @sentry/nextjs 11.9.0 → 11.30.0 (brings glob 14 and minimatch 11) and typescript-eslint 8.70.1 → 8.79.0 in the lock file. Left, build time only: two glob advisories fixed in 15.0.5 and 15.0.14. Forcing glob 15 with an npm `overrides` entry was tried and dropped: Sentry's upload filter then fails the webpack build that Hostinger runs (`e.isDirectory is not a function`), and CI does not see it, since it builds with Turbopack and no Sentry token. Sentry's own move is getsentry/sentry-javascript issue 28048; take that release when it is out. Checked with a webpack build against a fake local Sentry | Default (the owner asked for the update) | `AGENTS.md` Stack |
| 2026-12-30 | **Security dependency update (Hostinger's scan of leal.world: 45 findings, 2 critical, 14 high):** next 16.5.1 → 16.5.3 and eslint-config-next to match, next-intl 4.14.7 → 4.17.5, @sentry/nextjs 11.0.0 → 11.9.0 (smallest release with the tunnel cookie fix), the OTel logs set to 0.223.3 with @opentelemetry/resources 2.12.2 (brings core 2.12.2), vitest 5.0.2 → 5.1.2 (vite 8.3.x and @vitest/mocker fixed), and in the lock file cross-spawn 7.1.2, js-yaml 4.3.3, flatted 3.6.1, semver 6.3.2 and 7.8.6, glob 13.0.7. Left, build time only: glob 13 and minimatch 10 under the Sentry bundler plugin (fixes need glob 14 or 15, a major), and the typescript-eslint moderates in the ESLint tooling | Default | `AGENTS.md` Stack |
| 2026-12-30 | **Custom trips** (spec 0033, the full list of answers is there): one open request per customer, one offer per agency covering all the places, open 7 days, price per person or for the group; offer photos show without an admin check (exception to spec 0031, private offers only); losing offers are deleted after payment and the agency sees one line for 10 days; public reviews show only "Custom trip"; sign in codes go from 50 to 30 a day to make room for 20 emails; merged behind a switch that starts off; the `main` freeze is lifted for this spec | Owner | `docs/specs/0033-custom-trips/` |
| 2026-12-28 | **Lengths in the trip form are asked in hours and minutes**, not minutes only | Owner | spec 0031 |
| 2026-12-28 | **Standard trip form** (spec 0031): agencies answer closed questions, Leal writes the page in both languages; group trips are shown (largest, smallest, refund or another date) with payment and seats unchanged; an admin approves each agency photo before it shows; no unlimited seats on new trips, the largest group caps every date (**supersedes** 2026-12-11 "unlimited seats per trip" and "agencies write their trips' text" for new trips); the freeze is lifted for this spec | Owner | spec 0031 |
| 2026-12-29 | **Main colours** on every page: Deep Blue, Teal, Verified, Amber, Sand, Warm White (replaces the customer pages' white, near black, and pastel look). **Slogan** "Meet Egypt, As Promised" under the logo and as the home title (replaces the 3 word limit of 2026-12-10). Customer text follows the brand identity PDF; its promises stay within what the site does (rule 2: it never says every agency is verified) | Owner | `ui-tokens.md`, `messages/*.json` |
| 2026-12-21 | **A price per date** (spec 0024): an optional override on each date, following the trip price when empty; edits for new bookings only; "From" the lowest open date. **Optional activities and notes** (spec 0025, assistant's reading of the owner's screenshot, open to change): optional itinerary steps priced per person and paid on the day, never online; up to 5 notes; no USD or nationality prices (EGP only) | Owner (0024), Default (0025 details) | `docs/specs/0024-date-prices.md`, `docs/specs/0025-optional-activities-and-notes.md`, migrations `date_prices`, `optional_activities_and_notes` |
| 2026-12-21 | **Owner feedback round:** Terms and Privacy lose their draft notes; a Cancellation and Refund Policy page built from the Terms' own sections (closes Q22); a meeting point map link (Google Maps addresses only, pasted by the agency; **partly supersedes** 2026-09-26 "maps dropped": still no geocoding, embedded map, or place picker; any Google Maps link, the risk that a place page shows the agency's phone accepted for the pilot); per trip audience and minimum age; Arabic search and suggestions; picker choices kept across a language switch | Owner | progress-tracker, migration `trip_transport_and_audience` |
| 2026-12-13 | **Staff sign in follow up** (owner, after the final security review): a temporary password from Admin → Staff also clears the email's sign in lock; admins' security emails get their own budget (3 an hour, 6 a day; reset links 8 → 6 a day; with the tourist cap the total rises from 66 to 70, the limit), so strangers and agency logins can never drop an admin's new device warning; the 7 staff login functions any signed in user can call were checked: each acts only on the caller's own login; recording a device and spending a recovery code now need a live session, and a recovery code works only at the code step (aal1). A fresh code to turn two step off was tried and dropped (Supabase Auth's own endpoint removes a factor at aal2 anyway; spec 0023 Accepted limits). Migration `staff_sign_in_hardening` (goes live with its merge) | Owner | `docs/specs/0023-staff-sign-in-security.md`, `context/architecture.md` → Staff auth |
| 2026-12-12 | **Media limits raised:** an agency holds at most 25 photos and 5 videos (was 12 and 2), a trip at most 15 photos and 3 videos (was 12 and 2). The limit is on the media rows, so it holds whichever storage keeps the files (Supabase Storage or Cloudflare R2). Migration `media_limits` puts the numbers in one function, `private.media_limit(owner, kind)`, and both guards call it; pgTAP 178 fails if a guard holds its own numbers again (R2's `media_on_r2` replaces both guards with the old literals, so it must call `private.media_limit` when it syncs with main; merge order: `media_limits` first, then #53 renames `20261212110000_media_on_r2` to a timestamp after `20261212170000`, or local resets and the cloud push apply the two in the wrong order and R2 uploads fail with `upload_missing`). The app keeps all four in `src/config/platform.ts` (unit test `src/lib/media/limits.test.ts`); pgTAP 021, 023, 080, 081 moved to the new limits; the EN and AR upload texts and the `media_limit` error name both limits. File size limits unchanged | Owner (voice, via another session) | migration `media_limits` |
| 2026-12-12 | **Supabase stays on Free** ("I always use Supabase free"): the launch checklist's optional Pro step is dropped. Free has no daily backups and pauses after a week idle. Launch checklist items before the G3 wipe: §1 done (PR #35), §2 covered by CI e2e (all 10 brief scenarios, green on main 2026-12-12), §3 done (Vercel Hobby, Supabase Free). The wipe and every step after it stay with the owner | Owner | `docs/launch-checklist.md` §3 |
| 2026-12-12 | **Staff sign in security (spec 0023):** show password; sign in on the server behind Turnstile, with a lock after 5 wrong passwords per email from one address in 15 minutes (50 from all addresses; 30 tries per address; a reset clears it) and at most one email a day to the login; staff emails capped (notices 8 a day, reset links 8 a day; with the tourist cap at most 66 a day, so 30 always stay for booking emails); a browser the login used before is never held by the lock across addresses; a "security setting changed" email after a reset, a password change, two step on or off, a recovery code used, or recovery codes replaced; Turnstile on the new password form; "Forgot password?" for admins and agencies (a reset never signs in, so the authenticator still follows; same answer for every email; limited per address and per email); optional two step sign in for agencies (still required for admins); 10 recovery codes for every login with an authenticator; a new device email; "Sign out of all other sessions". Migration `staff_sign_in_security` (goes live with its merge). The "Change password" page is now "Password and security" and holds these settings | Owner | `docs/specs/0023-staff-sign-in-security.md`, `context/architecture.md` → Staff auth |
| 2026-12-12 | **Error messages reviewed** (owner: "see if it's logical, if it's user friendly... fix all the confused error messages"): every message under `<area>.errors` in EN and AR says what happened and what to do next. Vague "Something went wrong" messages now say what didn't happen ("We couldn't save your review just now"); the payment, sold out, security check, publish (lists what a trip needs), contact details, and reload messages are specific. A page that fails while rendering now shows a localized error page inside the site (`src/app/[locale]/error.tsx`: what happened, Try again, Back to home), reported to Sentry and PostHog, never the error itself; the last resort page got the same text and a home link. The agency portal's errors (the shared `admin.errors`) are now in Arabic; admin only errors stay English (admin is English only). Unit test `src/i18n/error-messages.test.ts`: no internals, no bare "something went wrong", full sentences, Arabic values match English, every customer and agency error in Arabic | Default | `messages/*.json` |
| 2026-12-12 | **Security dependency update before launch:** next 16.3.6 → 16.5.1 and eslint-config-next to match (critical Next.js advisories: unauthenticated RCE and SSRF in image optimization, `use cache` leaks, server action DoS), zod 4.6.5 → 4.6.7 (high), dompurify (via posthog-js) locked at 3.5.1 (high). `npm audit --omit=dev` left with 2 moderate, build time only (glob and minimatch under the Sentry bundler plugin and the ESLint plugins). Launch check the same day: 24 read only bots on leal.world (pages EN and AR at 390px and desktop, signed out gated routes, anon RLS, RPC, and storage probes, headers, API abuse, client JS secret scan, a 60 visitor burst) found no blocking issue | Default | `AGENTS.md` Stack |
| 2026-12-11 | **Spec 0021:** the tourist sign in email carries the 8 digit code only; its one tap link is removed (login CSRF: a link someone sends you signed you in to their account, and since spec 0019 checkout books with the account email). `/bookings/sign-in` only points to the code. No notice email after a sign in from the confirmation email | Owner, "continue then" after the recommendation (2026-12-11) | [0021](../docs/specs/0021-sign-in-email-code-only.md) |
| 2026-12-11 | **Spec 0022 (customer reviews):** completed bookings review once (1 to 5 stars, 10 to 1000 characters, no contact details) from the booking page by link, checkout cookie, or account (rule 9 amended); shown at once, admins hide with a reason, never for being negative; one agency reply; first name and last initial; one request email; ratings on trip and agency pages, cards, comparison, and `aggregateRating` on offer trips (SEO rule amended); edit or delete for 30 days, written until 90 days after the trip; a reviews switch, off until after G3 | Owner (chat) | [0022](../docs/specs/0022-customer-reviews.md) |
| 2026-12-10 | **Spec 0020:** the confirmation email's "Sign in and save my details" button signs the booking's email in once, within 1 hour (`platform.touristSignIn.bookingLinkHours`), saves the booking's name, phone, and nationality, and lands on the homepage; no sign in from a typed email without proof (rule 9); the usual sign in unchanged. "Explore destinations" on My bookings and Settings with no trip confirmed and ahead | Owner (chat) | [0020](../docs/specs/0020-sign-in-from-confirmation-email.md) |
| 2026-12-10 | **Spec 0019 (customer feedback round):** no flowers in the home hero; the tagline under the logo; destinations right after the hero as box cards; trip cards without the summary; **no seat counts anywhere a customer looks** (cards, trip page, compare; overrides brief §5 "View live availability" as a number; sold out still shows); the gallery collage back at the top of the trip page; a light blue Reserve box with the total and Reserve Now at the top of the booking card; signed in tourists book with the account email, and their name, phone, and nationality are saved after each booking (name and nationality read only once saved, phone editable; Settings "Your details"); customers ask to cancel with a reason from the email link, the booking browser, or the account, an admin confirms (the existing cancel; the refund line counted from the request's arrival, as Terms 16.5 says) or declines with a note, with WhatsApp support beside it; a request sent with the booking link emails the booking's address (security review guardrail, owner "yes build it"); **rule 9: the link token and the account view and ask to cancel**. Second round the same day: a 3 word header slogan, destinations in one scrolling row, no flowers anywhere, the trip title beside the booking card with the prices in it (no price card), "More trips" at full width | Owner (chat) | [0019](../docs/specs/0019-customer-feedback-cancellation-requests.md), project-overview §4 rule 9 |
| 2026-12-08 | Showcase listings on production for demos: 2 fictional agencies (Coral & Dune Expeditions, Nile Lantern Travel) and 2 trips per destination, real and bookable while XPay is in test mode ("forget about Google indexing"), seeded and erased by `scripts/showcase/`. **Owner's exception to rule 2** (the agencies and trips are samples, not real offers) until the erase, which must run before live XPay keys (`docs/launch-checklist.md` §5 step 0). Kept: no Verified Provider mark, no reviews or ratings, honest content (no "best", no invented statistics, wildlife and balloon caveats) | Owner | `scripts/showcase/`, launch checklist §5 |
| 2026-12-06 | Position 15 (spec 0018): Arabic trip title, summary, description and destination name as optional admin fields with English fallback (migration `arabic_content`). **Partly overrides Q20** (trip content English only) for these four fields on public pages | Owner | spec 0018, architecture → Search visibility |
| 2026-12-06 | No price in structured data for a trip with a mandatory extra cost; no `sameAs` until Leal has social profiles; no rating or review markup until real reviews exist; AI crawlers stay allowed; the "Book us on Leal" badge is its own slice after 15a | Owner | spec 0018 |
| 2026-12-06 | SEO skills: only the `SKILL.md` of `schema`, `seo-audit`, `ai-seo`, `content-strategy` (marketingskills @ `7f27586`), with overrides in AGENTS.md; keyword data from DataForSEO pay per call later (owner's account, user scope); guides and trip texts AI drafted in English and Arabic, owner approved | Owner | AGENTS.md skills, `docs/seo-plan.md` |
| 2026-12-06 | `leal.world` is the only host for every URL; `jawla-coral.vercel.app` gets a redirect | Owner | spec 0018 |
| 2026-12-06 | **Launch and G3 (spec 0017):** launch today regardless of what is finished; the G3 wipe keeps only the admin login and what belongs to it (authenticator, sessions, its own log entries) and removes every other user, tourist accounts included (replaces 2026-11-30); nothing on production is real; the §44 payment uses the owner's card and is refunded by an agency cancel. Later the same day: **no staging** (the current Supabase project is production; previews keep using it) and **Vercel stays on Hobby** at launch, risk accepted (replaces 2026-10-07's paid plans at G3) | Owner | spec 0017, build-plan G3 |
| 2026-12-06 | **Spec 0016 (position 14b):** "Sign in" and a profile menu (My bookings, Match marked Soon, Settings, Sign out) replace "Find a trip" and the My bookings link; `/sign-in` page; Settings at `/account` (email language, saved currency, sign out everywhere, delete account; bookings stay); My bookings without the email; full screen currency window with 31 currencies. Match = "people who match your vibe". Built before G3 and launch. Review answers (Q29): the new `/sign-in` privacy line approved; no fresh emailed code before deleting an account | Owner | spec 0016 |
| 2026-12-05 | **Home trimmed further, all buttons blue, agency card photos:** remove "How booking works" (steps and trust facts) and the closing band from home; every customer button `primary` blue; home hero = owner photo unless an admin hero is set; agency cards show the newest trip cover. **e2e on GitHub Actions only**, repo made public for the run, private after | Owner (asked in chat) | 0013 AC-21 amended, AGENTS.md |
| 2026-12-05 | **Spec 0013 round 4 (customer UX):** Travelio look kept, marketplace booking flow. Round 4 lives in spec 0013 (same branch and PR). Home order hero, featured trips, destinations, how booking works (with the trust facts), agencies spotlight, support band (only with a number), explore band; promise tiles, numbers band (stays on About), and tilted destination strip leave home. Support blocks hidden until `NEXT_PUBLIC_SUPPORT_WHATSAPP` is set (no "coming soon"). Nationality: "Most chosen" group, then A to Z. Phone booking in a bottom sheet; compact trip hero with the price on the first screen; list filters apply in place on change. Then "consistent through all pages": one header, three templates, token type scale | Owner (picked in chat) | [0013](../docs/specs/0013-customer-pages-redesign.md) Round 4 |
| 2026-11-30 | **Spec 0013 round 2**: every reference section adapted (table in the spec); new pages `/destinations`, `/about`, `/contact` (no form); the reference's "top destinations" carousel used for agencies; live counts only (no invented figures, reviews, team); the reference's photos kept for now as stand-ins in `public/design/framer/` (**replace before launch, G3; confirm the template license**). Not built: blog, categories, traveler stories, newsletter | Owner (asked in chat) | [0013](../docs/specs/0013-customer-pages-redesign.md) |
| 2026-11-30 | **Customer pages redesign (spec 0013)** in the taste of the Framer template "Travelio": hybrid palette (Travelio neutrals and pastel tints, Leal navy kept for buttons and logo; teal, amber, sand leave customer pages), light motion (home and discovery only, off under reduced motion), Stack Sans Headline + Source Serif 4 italic accents (Cairo + Amiri in Arabic). Overrides brief §27 to §29 for customer pages only; staff, admin, portal unchanged. Built now, before position 13. XPay: the adapter already matches the current docs (hosted Checkout Session, secret key bearer, `XPay-Signature`); the publishable key is not needed for hosted checkout | Owner (asked in chat) | [0013](../docs/specs/0013-customer-pages-redesign.md) |
| 2026-11-30 | **Spec 0010 AC-7 stays before G2:** the live PostHog check runs after S9 (connector on Leal's PostHog project) and before G2 is ticked; not waived | Owner | build-plan G2, spec 0010 |
| 2026-11-30 | **Brief tests 7 to 9 count through the admin cancel** (spec 0009: an admin cancelling on the tourist's or the agency's behalf); tourist self service cancellation (position 10) stays after launch. Evidence: e2e `brief-cancellations` (8, 9), `admin-operations` (7), pgTAP 100 | Owner | G2 evidence table above |
| 2026-12-05 | **PostHog discards client IP data** (`anonymize_ips` on, project 631004): browser events no longer keep the visitor's IP (rule 3). G2 ticked after the spec 0010 AC-7 live check | Owner (chat) | spec 0010, build-plan G2 |
| 2026-12-05 | **Launch moves to 2026-12-06** (the November 28 date passed). Tourist accounts (spec 0012, position 14) stay before launch: the owner builds them now. Q24 answered yes and the XPay account is approved for live payments; live keys and a live webhook endpoint come at G3. No admin review list for agency media | Owner (chat) | AGENTS.md, build-plan, spec 0014 |
| 2026-11-30 | **Tourist accounts (spec 0012, position 14)**: optional passwordless sign in (8 digit code plus link, our Resend door, sign up stays off), My bookings at `/bookings` matched by confirmed email, built after G2 and before 13; tourist accounts kept at G3; reviews in a later spec | Owner | [0012](../docs/specs/0012-tourist-accounts.md) |
| 2026-10-14 | **Spec 0009 (position 11) decisions**: admin cancel with a refund through the API (brief section 19 policy, a full refund override for a late customer cancel); one settlement per confirmed booking; eligibility by a 15 minute job; append only notes; a refunded booking's settlement held; a refund after payout allowed, flagged, alerted; COMPLETED by the same job 24 hours after departure; one slice. Q14 resolved for admin cancels; Q17 stays open (recorded 2026-11-21) | Owner (asked in chat) | spec 0009 |
| 2026-11-20 | **Launch November 28, 2026** (Q26 closed). Target schedule 4: 11 by 11-23, 12 by 11-24, G2 11-25, 13 and G3 by 11-27. XPay test mode verified end to end is a launch condition | Owner (picked in chat) | AGENTS.md, project-overview, build-plan |
| 2026-11-20 | **Verified Provider: Approved needs every requirement checked**, and checked items are locked while Approved (replaces the confirmation tick of spec 0006 AC-15); the requirement list is in the database too, so changing it is a migration. The draft wording of the mark and its explanation is approved (EN and AR; native review still applies) | Owner (picked in chat) | spec 0006 AC-15, AC-18 |
| 2026-11-19 | Contact rule hardened now rather than at the first agency text write (details in spec 0006 AC-7; PR #19 security review closed its three mediums): bidi overrides and marks beside an address refused; invisible characters and combining marks removed, NFKC, full stop lookalikes as `.`; phones checked with spaces removed, up to 3 other separators (never commas or colons, so prices, lists, and times pass); handles, more suffixes, spelled out addresses refused. Accepted cost: a date range such as `01/10/2026 - 30/04/2027` is refused and must be reworded | Owner ("do it in order"); details Default | spec 0006 AC-7, migration `contact_rule_hardening` |
| 2026-11-19 | A booking reference search in the agency portal ignores Upcoming or Past and the trip filter, like the departure filter (slice review nit 9); spec 0007 AC-8 amended, migration `agency_bookings_reference_any_time` | Owner ("do it in order", answering the question in chat) | spec 0007 |
| 2026-11-19 | The deferred contact rule hardening (invisible and bidi characters, lookalike digits, other separators; 08a security review) gates the first position that lets an agency edit public text, not position 07: in 07 the agency writes only `allocated_seats` and its profile is read only (spec 0007 AC-10) | Default | progress tracker 2026-11-19, spec 0007 |
| 2026-11-19 | **Q27 resolved:** the "no email, web address, or phone" rule also covers the agency's office area, name, and Arabic name (public on every card, profile, and trip page agency block), in Zod and the agency guard (new migration `agency_contact_rule_names`; checked only when a value changes); spec 0006 AC-7 amended | Owner (picked in chat, both 08a reviews raised it) | spec 0006, migration, code |
| 2026-11-19 | Position 08a build choices: the contact rule runs in the agency and media guards (security definer, checked only when the value changes) instead of a check constraint, so no writing role needs execute rights and older text never blocks a rename or disable; a web address is a scheme, `www.`, or a common web suffix (travel words such as `.tours` left out), phone runs count Arabic digits; `moveAgencyMedia` takes `mediaId` and `direction` like `moveTripMedia` (one shared admin `MediaManager`); pgTAP `080` and `081`; `PublicHeader` `nav` and `currency` are opt in; the agency list shows no currency picker (no prices), the profile does; "View public page" only while the agency is active; agency pages search placeholder "Name, title, or area" | Default | spec 0006 (amended in place, rationale build notes), code |
| 2026-11-19 | **Target schedule 3: 08a by 2026-11-20, 07 by 2026-11-22, 09 by 2026-11-24** (schedule 2's pace from 2026-11-19, every day counted; 09 built on 11-23 with 11-24 as buffer). Order unchanged; 08b, 11, 12, G2, and 13 after 09; the launch date is set after 09 lands (Q26) | Owner (picked in chat) | build-plan (Target schedule 3) |
| 2026-11-19 | **CI is the remote GitHub checks; local Docker only when really needed.** Merges rely on the GitHub Actions run (typecheck, lint, lint:rtl, format:check, unit, build, pgTAP, and e2e on GitHub's runners), not a full local run. Local Docker (local Supabase) starts only when a task really needs it: a migration and its pgTAP tests, `db:types`, or the dev server against the local DB. **Supersedes the 2026-11-10 local merge gate.** Actions last failed to start on 2026-11-11 and the workflow has no manual trigger, so the next PR (or a re-run of a failed run) shows whether it runs again; if not, the owner decides how to merge | Owner (asked in chat); the "really needed" list: Default | AGENTS.md CI line |
| 2026-11-10 | ~~**Merge gate while GitHub Actions is down:** every merge needs the full local run first (`npm run typecheck`, `lint`, `lint:rtl`, `format:check`, `test`, `test:db`, `test:e2e -- --workers=2`, `build`) with Docker running, and the PR description lists what was run and the counts.~~ Superseded 2026-11-19 (row above). The owner will not add a payment card to GitHub, so the cause (a `startup_failure` at 0 seconds, billed $0, not a quota) goes to GitHub support; if they fix it, CI returns with no change on our side | Owner (asked in chat) | AGENTS.md CI line |
| 2026-11-10 | **New schedule: positions 06b, 08a, 07, and 09 live by end of 2026-11-16** (6 days). Order 06b (11-11), 08a (11-12 and 11-13), 07 (11-14 and 11-15), 09 (11-16); **08b moves after 09** (it also waits on the legal wording of the mark, Q22); day 0 (today) unblocks GitHub Actions, commits the docs through PR #12, and runs the XPay test payment. The 2026-10-21 launch date has passed; the new date is open (Q26). If a day slips, 06b is dropped first, then 09 | Owner (asked in chat) | build-plan (Target schedule 2) |
| 2026-11-07 | **Support WhatsApp number** `+20 103 066 7963` set as `NEXT_PUBLIC_SUPPORT_WHATSAPP` in Vercel Production (the Preview environment still needs it: the CLI refused it without a prompt; add it in the dashboard), production redeployed; the home support band, trip, checkout, and booking support links open `wa.me/201030667963`. PR #13 merged without GitHub Actions: every run since 2026-11-07 ends in `startup_failure` at 0 seconds with the workflow unchanged (likely Actions billing or minutes on the private repo; owner checks github.com/settings/billing); merged on local checks, 619 unit tests, and the Vercel build; e2e still owed | Owner (asked in chat) | Vercel env, PR #13 |
| 2026-11-07 | **Legal pages published** ([PR #13](https://github.com/Moaz-Allam/Jawla/pull/13)): the owner's Customer Terms and Conditions v1.2 and Privacy Policy v1.0 (effective 2026-11-06, operator Ahmed Taia, Hurghada) at `/terms` and `/privacy` (Arabic at `/ar/...`), **published exactly as written, drafting notes included**; links in the public footer, the checkout acceptance line (new tab), and a booking page footer; in the sitemap. Follow-ups owed: Terms §3 unticked checkbox with version and time recorded, Privacy §10 cookie list against the real tools (PostHog analytics and replay, Sentry replay, Vercel Analytics) and a consent decision, and Terms §16.1 counts exactly 24 hours as a full refund (spec 0009 AC-11 says no refund; align the spec) | Owner (asked in chat) | src/content/legal, PR #13 |
| 2026-10-17 | **Spec 0009 Accepted** (position 11: admin operations), one slice. **Admin cancel with a refund through the API** brought forward from position 10 (customer more than 24h before departure: 100%, inside: 0% with a "refund in full anyway" override, agency or Leal: 100%; only whole refunds); one settlement per confirmed booking, eligible by a 15 minute pg_cron job, moves Processing, Settled (payout reference and paid on date), Held (reason), release by the clock; any refund of a booking holds its settlement ("Booking refunded"), after payout it is flagged and alerted; `COMPLETED` by the same job 24h after departure; append only notes; booking search by reference, customer (email, phone, name), agency, trip, departure date, status, expired holds hidden by default; cancellation email with a refund line. **Q14 resolved for admin cancels; Q17 stays open** | Owner (asked in chat; cross check fixes Default) | spec 0009 |
| 2026-10-14 | **Spec 0008 Accepted** (position 09: comparison). Picks in browser storage (no cookie, no account), toggles on every trip card and the trip page, a sticky compare bar (one combined bar with Reserve on phone trip pages), **a fourth pick replaces the oldest**, at least 2 trips to compare, "Main activities" from itinerary step titles, rows = brief §9 plus mandatory fees, next 3 open dates with seats, "View trip" and "Remove" per column, stale trips dropped with a notice, phone swipe table with sticky row labels, `compare_started` and `compare_viewed`, EGP only until 06b, no migration; spec 0005 AC-2 and 0006 AC-2 amended for the card toggle | Owner (asked in chat; cross check fixes Default) | spec 0008 |
| 2026-10-14 | **Spec 0007 Accepted** (position 07: agency portal). Pages: dashboard, trips, a trip's departures, bookings, agency profile; trips published and unpublished (drafts hidden); the agency changes seats only (up, or down to confirmed + held), until departure and also on unpublished trips; booking rows only for bookings ever confirmed; **agencies see the lead traveler's name and phone on confirmed bookings until 7 days after departure, beyond brief §22 and §23**; no agency email, no analytics events, no new schema; `agency_contacts.notes` becomes admin only | Owner (asked in chat; cross check fixes Default) | spec 0007 |
| 2026-10-14 | **Spec 0005 amended in place at the 06a verify:** AC-2 card order is cover, Featured mark, destination and agency line, title, duration, price, fees, date, "View trip" (Klook layout, as built); AC-10 "See all trips" sits at the end of the featured heading line; `verify.md` step 3 names the exact email off and on strings | Owner (asked in chat; picked the recommended option on each) | spec 0005 (index, verify, rationale) |
| 2026-10-13 | **Spec 0006 Accepted** (position 08: agency pages, slices 08a and 08b). The `/agencies` listing is added beyond the brief (brief §40, owner asked in chat) and folded into 08; pages before the badge (08a ahead of 09; 08b cut first after 09); agency photos and videos included (12 photos, 2 videos, same rules as trips); the 02b profile editor (spec 0003 AC-18) and trip page agency block (AC-21) move into 08a; the listing is derived from the visible trips read (no new definer function); empty agencies still show their profile (noindex until they have a trip) | Owner (asked in chat) | spec 0006 |
| 2026-10-13 | Verification design (08b): requirement items come from config (`platform.verificationRequirements`) with optional documents in a new private `verification` bucket and signed links; admin sets any status, audited with the house verbs; the public sees one column (`agencies.verified_at`, kept by a trigger, never displayed); the mark shows on the agency page, agency cards, trip page agency block, trip cards, and the home partner row; the explanation ("i") only on the agency header and trip page block; **Suspended also disables the agency** (reuses `disabled_at`, blocks the login, never re enables on its own, enable refused while Suspended); header "Agencies" link from 640px up (cross check: no room with the 06b currency picker) | Owner (asked in chat; cross check fixes Default) | spec 0006 |
| 2026-10-12 | **Spec 0005 Accepted** (positions 06a and 06b). The listing is one anonymous read of visible trips filtered in TypeScript (500 trip cap, then it moves into SQL) plus one definer function `api.trips_next_departures`; `/destinations/<slug>` routes; featured flag on trips (flagged first, newest fills to 6) with a "Featured" mark (owner exception to the design reference's no badges); hero and destination images uploaded by admins (brand colour and the newest trip cover as fallbacks); agency "Title" field and a partner agencies row; search over title, summary, destination, and agency; sort newest or price; sitemap and robots and the destinations admin (add, rename, image) pulled in from 02b; no Compare control on cards until 09, and the hero line drops "Compare trips" until 09 | Owner (asked in chat) | spec 0005 |
| 2026-10-12 | **Guest display currency**, overriding brief §40 (multi currency out of scope) and §15 (no accounts): visitors choose EGP, USD, EUR, or GBP in a header picker (cookie, no account); "about USD 29" shows under the EGP amount on home, listing, destination pages, and the trip page price; checkout, payment, booking, and emails stay EGP only. Rates: ExchangeRate-API Open Access (no key, credit link required), refreshed hourly by a pg_cron job calling `/api/cron/refresh-rates`, hidden after 3 days without a refresh. Built as slice 06b so it can slip. Project overview §1 ("Currency EGP only") to be reworded via `/sync` | Owner (asked in chat: "guest display currency, no account", feed "daily automatic") | spec 0005 |
| 2026-10-12 | Tool offers for the rates feed: MCP `@exchangerateapi/mcp-server` declined (publisher unconfirmed, a different domain from the provider); Agent Skill `pp-exchangerate-api` (third party CLI wrapper, audit rated MEDIUM): the owner asked to install it, the assistant did not run the third party installer; the owner may install it after reading its `SKILL.md` | Owner / Default | spec 0005 follow up |
| 2026-10-12 | **Spec 0004 Accepted.** Slices 03 to 05 are built, merged, security reviewed (G1), and the spec text matches the code. XPay facts still to confirm on live (account terms, fees, limits, marketplace use) are tracked in Q24 and `docs/xpay-support-brief.md`, not in the spec | Owner (asked in chat) | spec 0004 |
| 2026-10-12 | **Logo:** the owner's wordmark and app icon replace the text logo (brief §26 placeholder ends). Traced wordmark in `currentColor` (primary on light, surface on the admin bar), icon tile `#e0e2de` with the mark in `#113b5c`; favicon, SVG tab icon, and a square apple touch icon; emails keep the text name | Owner (files and "add those logos"); sizes and placement Default | ui-tokens, ui-registry, docs/design/brand |
| 2026-10-11 | **G1 fixes, behavior beyond spec 0004's text:** the booking link is `/bookings/<ref>/open?token=`, which sets an httpOnly view cookie (`leal_bv_<ref>`, 60 days) and redirects to the token free `/bookings/<ref>` (old `?token=` links still work through it); the payment cancel URL carries an HMAC `ct` and a cancel without it changes nothing; failed link checks limited per address and reference (30 in 10 minutes); Pay limited to 6 per address in 10 minutes; the recheck also looks up payments failed as `cancelled`; a refund below the captured amount made outside the app is never recorded (alert); full CSP and hardening headers; any production build counts as a deployment unless `LEAL_LOCAL_RUN=1`; `__Host-` cookies on deployments; XPay pages only on `https://` `xpay.app` and its subdomains. Spec 0004 AC-26, AC-28 to AC-30 and value sourcing to be updated (`/architect`) | Owner (asked in chat: "Everything code side"); values Default | code, architecture, code-standards; spec 0004 pending |
| 2026-10-11 | Slice 05 build choices: the fake provider speaks XPay's JSON, signs like XPay with a public secret, and serves a local hosted page (Pay, Pay without webhook, Fail, Cancel, Deliver again), state in `globalThis`; `appOrigin()` honours `LOCAL_APP_ORIGIN` off deployments; a session's `paymentStatus` decides "paid" whatever the event name; a partial `charge.refunded` is ignored (we only refund in full) and `refund.failed` alerts; a paid event without an amount asks XPay, else alerts and answers 500; `payBooking` returns the payment URL so the browser sends `payment_attempted` by beacon before leaving; the checkout page redirects after settling a cancel; failed booking link checks counted per address on failure; Resend 409 counts as sent; the outbox writes one file per idempotency key; local ops address `ops@leal.local`; refund retries list XPay's refunds first only when a request was made before; a stuck refund alerts under one key; Vercel Analytics and Speed Insights drop query strings; the share link uses the page language | Default | code, spec 0004 |
| 2026-10-11 | Review minors fixed as recommended by the reviewer, including two behavior additions beyond spec 0004's text: a refunded duplicate payment (AC-26) emails the tourist ("Your extra payment for {reference} is being refunded", keyed by refund id); failed booking link checks block the address (no check at all) once 30 fail in 10 minutes. Spec 0004 AC-26/AC-29 text to be updated to match (`/architect` or the next spec touch) | Owner (asked in chat: "fix all of them") | code; spec 0004 pending |
| 2026-10-11 | Review fixes: a hold never shows as expired while a payment is open (a late payment still confirms when seats are free, else it is refunded, so screens wait for the provider); the checkout page then says "Your seats are no longer held..." and keeps Continue to payment and Cancel; a `CREATED` payment older than 60 seconds is dead (failed as `provider_error` by the next Pay or Cancel, never shown as open) | Default | code, spec 0004 |
| 2026-10-11 | Rules 8 to 11 (verified payments only, unguessable tourist access, no client secrets, escaped content) written into project-overview §4, as approved on 2026-10-09 (Q2) | Owner | project-overview §4 |
| 2026-10-11 | **Spec 0004 amended in place (one interface line):** `listRefunds(sessionId)` instead of `listRefunds(paymentIntentId)`, because XPay lists refunds by charge only; the adapter reads the charge from the session. Value sourcing row and the follow up check updated to match | Owner (asked in chat) | spec 0004 |
| 2026-10-10 | **App renamed to Leal** (domain `leal.world`, bought by the owner); Arabic pages use the same Latin name. Tool and account names keep `jawla` (Vercel project and `jawla-coral.vercel.app`, Supabase "Jawla" and `jawla-staging`, Sentry `jawla-i1`, GitHub `Moaz-Allam/Jawla`, PostHog org, local `project_id`, the `jawla-dev` preview). Code identifiers follow the app: cookie `leal_ck_<reference>`, OTel `leal-web`, local logins `@leal.local`. Supersedes the 2026-09-26 placeholder brand | Owner | brand.ts, project-overview, ui-tokens |
| 2026-10-10 | Position 04 build choices: off deployments a Turnstile test key result (`result_with_testing_key`) is accepted without the action and hostname checks, on deployments never; a deployment without the site key keeps Reserve Now closed instead of erroring; Turnstile is checked before the rate limit (bots never write to it); `api.checkout_create_hold` takes the settings from `platform.ts` with `p_analytics_id` optional and last; the booking guard refuses a snapshot that differs from the trip and departure (`invalid_snapshot`); `invalid_settings` and `invalid_client_hash` mean a server bug; Cancel reservation shows a "cancelled" state in place; "Expired" is computed in app code with the server clock on the admin page | Default | spec 0004 (in place where it matters), code |
| 2026-10-10 | Skill review (spec 0004 task 7): Resend vendored as markdown only (no SDK, per the spec); Turnstile vendored as one reference file (its wizard creates widgets and handles secrets, owner steps); PostHog instrumentation declined (generic, and its `identify` example sends email, rule 3). Owner may override | Default (owner picked them "after review") | AGENTS.md skills |
| 2026-10-10 | E2E: every visitor context sends its own documentation range `x-real-ip` (Vercel overwrites it in deployments), so per address limits never mix parallel or repeated runs; time passing is one SQL statement through `npx supabase db query --local` | Default | e2e/support |
| 2026-10-10 | AC-19's payment and refund columns join the admin departure page with slice 05 (task 18): no payments exist in slice 04 | Default | spec 0004 task 18 |
| 2026-10-09 | **`api` schema:** security definer functions reachable through the API live in a separate exposed schema `api` (functions only, an allowlist pgTAP check); `public` keeps no definer function (position 01's check stays); invoker functions stay in `public`. Owner adds `api` to the cloud project's exposed schemas before slice 03 merges. Spec 0004 updated in place | Owner | spec 0004 (rationale), architecture (at task 20) |
| 2026-10-09 | **Spec 0004 accepted.** Departures `scheduled`/`cancelled` only; sales close **24h before departure**; cancel or move a departure only with no seats sold or held; several dates at once; "Only N left" at ≤3; sold out dates shown disabled; child price with a per trip max age; every person takes a seat; 1–10 travelers with at least one adult; no price per date | Owner | spec 0004 |
| 2026-10-09 | Holds: a hold is a booking row with `hold_expires_at`; **no EXPIRED state** (derived, rule 5 unchanged); one hold extension at pay start; retry a failed payment while the hold lasts (max 3 attempts); abandoned checkout details erased after 7 days (pg_cron); rate limits 5 per 10 min and 2 active holds per address; Turnstile managed via script tag, refuse when unverifiable; tourist writes only through the server with the secret key | Owner | spec 0004 |
| 2026-10-09 | Payments: XPay hosted checkout, **cards and ValU only (no Fawry)**; paid but unconfirmable → `ADMIN_CANCELLED` by `system` + automatic full refund via XPay's API (alert on failure); recheck pending payments **every 10 minutes** (pg_cron + pg_net, secrets in Supabase Vault); booking reference `BK-` + 6 random characters; confirmation by secret link only (**Q7**); Resend via fetch, hand written templates, one ops email per booking (not in the brief, owner approved); WhatsApp support link when the number is set; settings in `src/config/platform.ts` | Owner | spec 0004 |
| 2026-10-09 | **Q2 resolved:** the four candidate rules (verified payment only, unguessable booking access, no client secrets, escaped content) are rules that never bend; project-overview §4 is updated when spec 0004 slice 05 is built | Owner | spec 0004, project-overview §4 (at build) |
| 2026-10-09 | Skills picked for vendoring after review (spec 0004 task 7): Resend, Cloudflare Turnstile, PostHog instrumentation; owner connects the Resend and Cloudflare MCP servers | Owner | spec 0004, AGENTS.md (via `/sync`) |
| 2026-10-09 | **Payment provider: XPay** replaces Paymob as the target (Individual track goes live without company registration; Stripe like API with signed webhooks, idempotent refunds). Paymob stays a later option behind the same adapter. **Resolves Q5**: no manual fallback planned | Owner | architecture single doors, AGENTS.md services |
| 2026-10-09 | **Q16:** departures are always `Africa/Cairo` | Owner | spec 0004 |
| 2026-10-09 | **Q15:** each trip gets an optional **separate child price** (adults pay the trip price); snapshot both at booking | Owner | spec 0004 |
| 2026-10-09 | **Q13:** a payment that lands after the hold expired confirms the booking if seats are still free, else a full automatic refund (never oversell) | Owner | spec 0004 |
| 2026-10-09 | **Q23:** rate limits live in a Postgres table (no new vendor) | Owner | spec 0004 |
| 2026-10-09 | **Scope and schedule:** everything stays in except position **10 (self service cancel and refund), deferred past launch** (admins refund manually in the XPay dashboard; brief tests 7 to 9 move with it). Target 3 days, not a hard limit; the owner executes and takes what it takes | Owner | build-plan |
| 2026-10-09 | **Process for 03 to 05:** one combined spec (0004) written up front, tests first on holds, inventory, pricing, and payment webhooks, one fresh security review at G1 | Owner | build-plan |
| 2026-10-09 | `media` bucket: admins upload only into `trips/<uuid>/` or `agencies/<uuid>/` and never replace a stored file (spec 0003 AC-15 amended); design screenshots stored as JPEG | Owner | spec 0003, architecture |
| 2026-10-08 | Position 02a build choices: icons are a small inline SVG set (no icon dependency); gallery is one set of tiles (phone scroll snap carousel, desktop CSS grid mosaic) plus a native `<dialog>` viewer; Next.js images in WebP (default format, protects the Hobby resize quota); admin preview renders inside the admin shell in English; the race test commits fixtures through dblink in `session_replication_role = replica` (no audit residue); `scripts/e2e.mjs` keeps Storage running; `html` gets `scroll-padding-bottom` so sticky bars never cover focused fields; desktop meta row shows destination and agency only (pickup is already a chip) | Default | code, architecture, code-standards |
| 2026-10-08 | Found at 02: the 0002 per schema `alter default privileges ... revoke execute ... from public` does not remove PUBLIC's global default; every new function revokes it explicitly (pgTAP 010 checks) | Default | architecture, code-standards |
| 2026-10-08 | **Q11 resolved:** trip and agency media in one public Supabase bucket `media` (admin only writes); photos shrunk in the browser (2400px JPEG) and resized by Next.js `<Image>` on Vercel; MP4 video ≤25 MB / 60 s in the same bucket, poster first, tap to play. Limits 12 photos + 2 videos per trip | Owner | spec 0003 |
| 2026-10-08 | Trip data shape: destinations table (admin adds/renames), duration as hours or days + nights, inclusion checklist + free text, itinerary steps (day, time, title, details), extra costs with unit (per person / per booking) and **always paid on site** (never online), pickup time = departure time, plain text content, summary max 160 | Owner | spec 0003 |
| 2026-10-08 | Trip lifecycle: publish needs required fields + 1 photo + active agency (DB enforced); slug fixed after first publish; agency fixed; only never published drafts deletable; edits go live on save, last save wins; disabled agency hides its trips automatically | Owner | spec 0003 |
| 2026-10-08 | Agencies gain public profile fields (logo, about, office area, founding year) and private contacts (phone, WhatsApp, email, contact person, notes) readable by admins and the agency's own login; contacts audited without values | Owner (audit form: Default) | spec 0003 |
| 2026-10-08 | **AI summary via OpenRouter free model** (not in brief; owner request): "Suggest summary" button only, admin edits and saves, summary still required to publish; model id in `OPENROUTER_MODEL`. **Rule 4 gains a fourth door** `src/lib/ai/` | Owner | spec 0003, project-overview §4 (to update at build) |
| 2026-10-08 | Public trip pages: placeholders for parts of later positions (dates, Reserve Now, Compare, support); carousel + full screen viewer; admin preview page; **indexable now** (recommendation was noindex until launch); SEO = brief list + JSON-LD `TouristTrip` + sitemap/robots; unknown/unpublished trip → normal 404; Western digits on Arabic pages | Owner | spec 0003 |
| 2026-10-08 | **Design reference: Klook** (owner screenshots in `docs/design/`): copy layout, alignment, and component shapes; colors and fonts from our tokens; rules win over the reference. Trip page: phone carousel + sticky bottom bar, desktop mosaic + price card + sticky tabs + itinerary sidebar, inline collapsible itinerary days on phones, deep blue heading bar; Klook extras left out except a "More trips in <destination>" row (02b). Extra costs, pickup, cancellation never collapsed | Owner (mapping: Default) | `docs/design/README.md`, spec 0003 AC-11, AC-12, AC-25 |
| 2026-10-08 | Declined the Composio "OpenRouter Automation" skill (needs Rube MCP, unknown source/license). Owner may connect `@th3nolo/openrouter-mcp` themselves | Owner | spec 0003 follow-up |
| 2026-10-08 | Position 01 review fixes: "must change password" enforced in the database (`current_staff()` requires the mark cleared; own row readable via `current_login()`); client forms use `method="post"` with submit disabled until hydrated (no native GET leaking typed passwords into URLs); login does a full page load to `/staff` after sign in; audit view formats only valid `*_at` values and shows the recorded actor role | Default (security + slice review) | spec 0002 (amended), architecture, docs/reviews |
| 2026-10-08 | Kept AC-2's "access disabled" message for banned accounts even though it reveals that an email belongs to a disabled account (security review L1). Owner may revisit | Default | docs/reviews |
| 2026-10-07 | Position 01 build choices: forms submit via `useFormAction` (React 19 clears fields after `<form action>` even on errors); `/admin` routed by a next-intl instance with locale detection off (no /ar bounce); last admin lock proven with dblink in its own pgTAP file; Node scripts import TS via Node 24 type stripping; e2e runs with analytics/Sentry off | Default | code-standards, architecture |
| 2026-10-07 | Local `[auth.email] enable_signup` stays **true**: the CLI maps it to the email provider, and false blocks email sign in. Sign up is off through `[auth] enable_signup = false` | Default | config.toml |
| 2026-10-07 | **Launch moved to October 21, 2026** (Q18). P1 cut order if at risk: 09 Comparison, then 08 Verified badge (deferred post-launch) | Owner | AGENTS.md, project-overview, build-plan |
| 2026-10-07 | **Paid plans at G3** (Supabase Pro + Vercel Pro), not before; free during the build | Owner | blockers, G3 |
| 2026-10-07 | **Q20: trip/agency content English only** in the pilot; only UI chrome is bilingual. `agencies.name_ar` (spec 0002) stays optional | Owner (`name_ar` reading: Default) | project-overview, architecture |
| 2026-10-07 | Local Supabase analytics disabled (`supabase/config.toml`): vector restart-loops on Windows Docker Desktop | Default | config.toml |
| 2026-09-26 | Payment gateway target: **Paymob** (EGP). Stripe rejected: not available to Egypt-registered businesses. Company registration in progress → sandbox now, live keys pending | Owner | architecture single doors |
| 2026-09-26 | Email: **Resend** (transactional + Supabase Auth SMTP) | Owner | architecture single doors |
| 2026-09-27 | ESLint 9.39.5 instead of 10 (eslint-config-next 16.3.6 incompatible with 10) | Default | spec 0001 notes |
| 2026-09-27 | Error handling: expected failures are `{ ok: false, code }` results mapped to messages; unexpected errors throw to Sentry | Default | code-standards |
| 2026-09-27 | Local Supabase on ports 553xx; `npm run db:env` writes local values to `.env.development.local` | Default | AGENTS.md |
| 2026-09-27 | Spec 0001 **Accepted**; 14-position build order confirmed | Owner | spec 0001, build-plan |
| 2026-09-27 | **Free plans for now: Vercel Hobby + Supabase Free.** Supersedes the Pro recommendation. Known limits, revisit before launch: Vercel Hobby terms are non-commercial; Supabase Free pauses a project after 7 days of low activity and has no backups | Owner | S2, S3 |
| 2026-09-27 | **Spec 0002 Accepted** (staff auth): roles in a `staff_members` table read by private DB helpers; one login per agency; temporary passwords now, email invites + self-service reset at position 05; browser-side sign in; role/agency/email/slug fixed after creation; generic `audit_log` written by triggers (resets audited as `staff.password_issued`); admin UI English, portal EN + AR; admin MFA required before G2 | Owner | spec 0002 |
| 2026-09-27 | **No staging DB until launch.** Pre-launch, previews and production share the Jawla DB (all data is test data). At gate G3: wipe prod, load real data, create `jawla-staging` (2nd free project in the Jawla org), point Vercel Preview env at it. Mandatory once real bookings exist | Owner | build-plan G3 |
| 2026-09-27 | ~~Staging DB: free `jawla-staging` as the second free project in the Jawla org~~ deferred to launch (row above) | Default | S3 |
| 2026-09-27 | ~~Staging DB: option **B**, free `jawla-staging` in org "Moaz" after pausing idle `quraan`~~ superseded same day (placement above) | Owner | S3 |
| 2026-09-27 | GitHub: **Moaz-Allam/jawla**, private | Owner | S4 |
| 2026-09-27 | **npm** with exact pins (`.npmrc` `save-exact=true`), replacing pnpm: wizards and Vercel already on npm | Owner | spec 0001 |
| 2026-09-27 | Removed `flags` + `@flags-sdk/posthog` (not in brief) | Owner | package.json |
| 2026-09-27 | Move wizard-created root `app/` + JS configs to `src/` + TypeScript during position 00 | Owner | spec 0001 |
| 2026-09-27 | Arabic font: **Cairo** (Inter stays for Latin) | Owner | ui-tokens |
| 2026-09-27 | Sentry: PII-safe `dataCollection` shared by client/server/edge (`sentry.shared.js`); session replay **on error only** (PostHog does general replay; avoids two recorders on phones) | Default | code |
| 2026-09-27 | **PostHog on US cloud** (owner kept existing US project; supersedes EU default). Uses: analytics events, masked session replay, **server logs via OpenTelemetry** (not in brief; owner-approved). Basic wiring moves to position 00 | Owner | spec 0001 |
| 2026-09-26 | Extras: Sentry (new EU org), PostHog + masked session replay, Cloudflare Turnstile + rate limit on start-checkout, uptime alerts | Owner | build-plan |
| 2026-09-26 | Accounts: Vercel **Pro team** (Hobby is non-commercial per Vercel terms; Pro $20/mo) + new Supabase **Pro org** (Free pauses after 1 week idle, has no backups, org "Moaz" at its 2-project cap; plans can't mix in one org; Pro $25/mo incl. one Micro). Prod in `eu-central-1`, Vercel functions `fra1` | Default, pending owner action | Owner setup checklist |
| 2026-09-26 | **Bilingual: English (default) + Arabic RTL** from day one, via next-intl; logical CSS only. Goes beyond brief §40 ("only if trivial"); owner accepts the cost | Owner | spec 0001, ui-rules |
| 2026-09-26 | ~~Placeholder brand: "Jawla" (en) / "جولة" (ar), in `src/config/brand.ts`~~ superseded 2026-10-10 by **Leal** | Owner (ar form: Default) | spec 0001 |
| 2026-09-26 | Hosting: Vercel (staging + PR previews) + Supabase cloud | Owner | spec 0001 |
| 2026-09-26 | Git: GitHub remote, GitHub Actions CI | Owner | spec 0001 |
| 2026-09-26 | Build order proposed from brief §41/§42, sliced into 14 tracer-bullet positions (00–13) | Default | build-plan |
| 2026-09-26 | Rules 5–7 added from brief (separate state records, no auto payouts + configurable commission, audit log) | Owner (brief) | project-overview §4 |
| 2026-09-26 | Design layer created now, not later: brief supplies palette/type/buttons and puts tokens in days 1–2. **Supersedes** Q&A answer "design layer later" | Owner (brief) | ui-tokens/rules/registry |
| 2026-09-26 | Actors = tourist (no account), agency (portal), admin. **Supersedes** Q&A actors (traveler accounts, operators) | Owner (brief) | project-overview §2 |
| 2026-09-26 | Payments: EGP only, provider behind adapter with approved fallback; provider TBD. **Supersedes** Q&A choice of Stripe | Owner (brief) | project-overview §4 rule 4 |
| 2026-09-26 | Maps/geocoding dropped: not in brief; pickup is text (area, instructions, time). **Supersedes** Q&A integration choice | Owner (brief) | project-overview |
| 2026-09-26 | Product brief imported as `docs/brief/pilot-features.md`; precedence #4 | Owner | project-overview §6 |
| 2026-09-26 | Pin TypeScript 6.0.3, not 7.x: `typescript-eslint` 8.70.1 requires `typescript <6.1.0` | Default | spec 0001 |
| 2026-09-26 | ~~Package manager pnpm 10.15.0~~ superseded 2026-09-27 by npm; Node 24 LTS | Default | spec 0001 |
| 2026-09-26 | Test stack: pgTAP (`supabase test db`), Vitest, Playwright | Default | spec 0001 |
| 2026-09-26 | Money as integer piasters; departure rules computed in DB against `timestamptz` | Default | code-standards |
| 2026-09-26 | Spec statuses use the `/architect` vocabulary (Proposed / In Progress / Accepted / Superseded / Assumed) | Default | AGENTS.md |
| 2026-09-26 | Build order is strict: one position at a time, stop-and-ask on rules/open questions | Owner | build-plan |
| 2026-09-26 | Tracer-bullet unit = full-stack capability slice (migration → RLS → data → logic → action → UI) | Owner | build-plan |
| 2026-09-26 | Rules 1–4: never oversell; nothing sold is invented; private data via RLS; one door per risky system | Owner | project-overview §4 |
| 2026-09-26 | Stack: Next.js + Supabase (Postgres/Auth/RLS/Storage) + Tailwind + Vitest | Owner | spec 0001 |

## Open questions

Check before designing anything that touches one. Resolve → move to the decision log. Ordered by what
they block soonest.

| # | Question | Blocks |
|---|---|---|
| Q28 | **Spec 0012 reviews (2026-12-06), tourist sign in hardening beyond the spec:**<br>~~(a) M2: add a global hourly and daily cap on sign-in emails?~~ **Done 2026-12-06 (owner: "do the recommended")**: spec 0012 AC-9b, 20 an hour, 50 a day, warning from the 25th; raise in `platform.touristSignIn.cap` with a paid Resend plan.<br>(b) L2: let staff creation delete an unconfirmed tourist that holds the address (audited), instead of refusing with "already has a tourist account"?<br>(c) L1/L5: turn on Supabase Auth CAPTCHA (Turnstile) on `/otp`? Supabase's own endpoint reveals whether an address has an account and can replace a tourist's codes. The staff login form would need the widget.<br>(d) FAQ `a6` still says a booking opens only from the email link. Add "or sign in at My bookings with the email you booked with"?<br>~~(e) Add `tourist` to the admin audit filter?~~ **Done in spec 0016 AC-13** (role label and filter). | The rest can follow launch |
| Q27 | **G2 review (2026-11-30):** S2, audit agency reads of tourist contacts (one audit row per `agency_bookings` call that returned a contact), or accept unaudited reads for the pilot? ~~R8 (AC-7 before G2?)~~ resolved: do it after S9 (owner 2026-11-30). R9/S3, launch without a way to revoke a booking link? | Ticking G2; G3 |
| Q1 | **Skill clash:** user-level `/scope` tracks feature status in `docs/scope/`; this project tracks order in `build-plan.md`. Until decided: build-plan is authoritative, don't run `/scope` | Any `/scope`, `/develop` run |
| Q26 | ~~**New launch date.**~~ **Closed 2026-11-20: November 28, 2026.** 2026-10-21 passed with positions 06b, 08a, 08b, 07, 09, 11, and 12 unbuilt. Owner target 2026-11-16 (06b, 08a, 07, and 09) was missed: only 06b landed (2026-11-10). Target schedule 3 (owner 2026-11-19): 08a by 11-20, 07 by 11-22, 09 by 11-24; then 08b, 11, 12, gate G2, and 13 launch prep. Set the launch date after 09 lands, from the real pace | Launch date in AGENTS.md, project-overview, build-plan |
| Q25 | **Limits for shared addresses** (G1 review, likely issue 6): hotel Wi-Fi and mobile carriers put many tourists behind one address. Reserve Now allows 5 attempts in 10 minutes and 2 active holds per address, Pay 6 in 10 minutes. Keep these for the pilot, or loosen them (for example key Reserve Now by address and trip)? Booking links no longer share a limit (keyed by booking) | Pilot traffic from hotels and groups |
| Q24 | ~~**XPay for a marketplace:**~~ **Answered 2026-12-05 (owner checked with XPay): yes, the account may collect for agencies; the account is approved for live payments.** Was: may an Individual account collect money that belongs to agencies? Fees, payout timing, live refunds by API? (owner asks XPay; question list and answer log in `docs/xpay-support-brief.md`, written 2026-10-10; the public docs do not answer it, section 9 lists what is still open; **email sent to XPay 2026-10-12, no reply yet**) | 05 live |
| Q22 | ~~Terms and privacy published 2026-11-07 (PR #13).~~ **Closed 2026-12-21 (owner): the draft notes are removed and `/cancellation-policy` repeats the Terms' cancellation and refund sections.** Was: the Terms name a separate "Cancellation and Refund Policy" that does not exist as its own page, and both documents are drafts for legal review. | XPay live review; wording of the "Verified Provider" mark (spec 0006, launch gate for 08b) |
| Q7 | ~~Resolved for 05 (owner 2026-10-09): secret link only.~~ Reference + email/phone lookup comes with 10 | 10 |
| Q14 | ~~Resolved for admin cancels (spec 0009, 2026-10-17): through the API.~~ Refund execution for tourist self service cancellations (10): manual in the XPay dashboard or via the API? (System refunds go through the API since slice 05, with alerts and a manual fallback after 24 hours) | 10 |
| Q17 | Admin cancels a whole departure that has bookings: auto-cancel them as `ADMIN_CANCELLED`/`AGENCY_CANCELLED` with full refund? (Spec 0004 refuses the cancel while seats are sold or held) | 10 |

## Owner setup checklist

Accounts, billing, terms, and secrets are the owner's to handle; Claude never creates accounts, accepts
terms, adds payment methods, or reads/pastes secret keys. Secrets go straight into Vercel env
(`vercel env add` / dashboard), GitHub (`gh secret set`), and local `.env.local`, never into chat.
Public values (Supabase URL/anon key, Sentry DSN, PostHog key, Turnstile site key) may be shared in chat.

| # | Action (owner) | Then Claude | Blocks |
|---|---|---|---|
| S1 | **XPay** (2026-10-10): sign up at app.xpay.app (test mode), register the webhook endpoint `https://leal.world/api/webhooks/xpay` (after S5 attaches the domain; else `jawla-coral.vercel.app`) with the seven events listed in spec 0004 (the six plus `refund.failed`), make sure ValU is enabled under Settings, Payment methods, add the test secret key, the webhook signing secret, and `PAYMENT_PROVIDER=xpay` to Vercel env (key and secret also in `.env.local`); check the open XPay facts in spec 0004 Follow-up; then submit the Individual live application. Ask XPay Q24. Also generate `APP_HMAC_SECRET` and `CRON_SECRET` in Vercel, and after slice 05 merges add Supabase Vault secrets `reconcile_url` and `reconcile_secret`. **Slice 05 is built (2026-10-11):** deployments now need `PAYMENT_PROVIDER=xpay` in Production and Preview (a deployment refuses the fake), `XPAY_SECRET_KEY`, `XPAY_WEBHOOK_SECRET`, and `CRON_SECRET` (16 or more characters); without them checkout refuses to take payments. Locally the default is the fake; `PAYMENT_PROVIDER=xpay` in `.env.local` only to try XPay test mode on `next dev` (end to end tests always force the fake). **G1 (2026-10-11):** in test mode, check the hosted checkout page's address: the app only sends tourists to `https://xpay.app` or a subdomain of it (`isXpayPage` in `src/lib/payments/xpay.ts`); any other host makes Pay fail until that check is widened. Never set `LEAL_LOCAL_RUN` on Vercel; set `LEAL_LOCAL_RUN=1` only for a local `next start` | ✅ XPay adapter built (slice 05); test mode once the keys exist | 05 |
| S2 | ✅ Vercel project `jawla` on **Hobby** (owner: free for now), GitHub connected, CLI linked. Reconnect the Vercel connector to the personal scope `moaz-allam-4163s-projects` (still 403 on 2026-10-07). Production alias is `jawla-coral.vercel.app`; `jawla.vercel.app` belongs to someone else | ✅ previews deploy; `fra1` pinned | — |
| S3 | ✅ Org + project "Jawla" (ref `ulfnkgkmlmegqrciciqe`, Frankfurt) on **Free**, CLI logged in + linked, connector sees it. Staging deferred to launch (decision log) | At G3: create `jawla-staging`, repoint Vercel Preview env | G3 |
| S4 | Confirm GitHub repo name + private + personal/org | Create repo via `gh`, branch protection requiring CI | 00 (AC-13) |
| S5 | ✅ Domain **`leal.world`** bought (2026-10-10). Attached to the Vercel project 2026-10-10: `leal.world` is the production domain, `www.leal.world` redirects to it (308), certificates issued. Mail: Microsoft 365 mailbox `info@leal.world` works (MX, SPF, autodiscover added in Vercel DNS); Resend DKIM, SPF (`send.`) and DMARC records exist and a test email arrived. Still to do (owner): redeploy so `VERCEL_PROJECT_PRODUCTION_URL` becomes `leal.world`, add `leal.world` to the Turnstile widget hostnames, set `OPS_EMAIL=info@leal.world` and `EMAIL_PROVIDER=resend`, keep `EMAIL_FROM` on `@leal.world` | Production URLs, emails from `bookings@leal.world`, Vault `reconcile_url` = `https://leal.world/api/cron/reconcile-payments` | 05 email, launch |
| S6 | Create Resend account, verify domain, add `RESEND_API_KEY`, `EMAIL_FROM` (`Leal <bookings@leal.world>`), `EMAIL_PROVIDER=resend`, and `OPS_EMAIL` to Vercel env. Without them booking emails are skipped with a Sentry warning and the booking page is the only confirmation. **G1 (2026-10-11):** keep Resend **click and open tracking off** for `leal.world` (the domain's settings in the Resend dashboard; API: update the domain with `click_tracking` and `open_tracking` false): click tracking rewrites the booking link through Resend's redirector, so the view token would pass through a third party | ✅ Email door built (slice 05); Supabase Auth SMTP still to do | 05 |
| S7 | ✅ WhatsApp number `+201030667963` (2026-11-07), in Vercel Production and Preview (Preview seen 2026-12-05) | Support links live (position 12 audits the rest) | 12 |
| S8 | ✅ Sentry EU org `jawla-i1` / project `jawla`; Vercel integration added DSN + auth token; connector reads `jawla-i1` (2026-10-07). **Revoke the wizard token printed in chat** (Sentry → Settings → Auth Tokens), unconfirmed | ✅ `@sentry/nextjs` wired 2026-09-27 (PII-safe, DSN from env, error-only replay) | — |
| S9 | ☐ **Reopened 2026-11-30, blocks G2:** the PostHog connector now signs in to another account (only org "Aldebyani", EU cloud, project "aldebyani"), so Leal's project is unreachable. Owner: reconnect the PostHog connector with the account that owns org **Jawla** (US cloud) and select project 631004; then Claude runs spec 0010 AC-7 (11 events from one click through, no personal data, abandonment funnel saved). Before: PostHog project (US cloud), created by the Vercel integration: org **Jawla**, project 631004 (key `phc_twU…`). Connector reconnected to it 2026-10-08; production sends `$pageview`, `$exception`, `$rageclick`. Unused Nuxt/Vite/`PUBLIC_` copies in Vercel env may be deleted. **Consider:** project setting "Discard client IP data" is off (`anonymize_ips: false`), so tourist IPs are stored (rule 3) | Client init exists (wizard); proxy, masked replay, OTel logs at position 00 | 00 |
| S10 | Create Cloudflare account, Turnstile widget, add secret to Vercel env | Bot check on start-checkout | 04 |
| S11 | Create Better Stack or UptimeRobot monitor → your phone | Health endpoint | G1 |
| S12 | After launch: Google Search Console (Domain property, DNS TXT), then Bing Webmaster Tools (import) and Ahrefs Free; submit the sitemap only after the G3 wipe and real listings. Full list: `docs/seo-plan.md` §1 | Sitemap route; measurement table in `docs/seo-plan.md` §4 | Post-launch |
| S19 | ✅ **Position 15 (spec 0018), 2026-12-06:** 1. migration `arabic_content` applied to the cloud project before the merge (owner's choice; `db push`); 2. `jawla-coral.vercel.app` redirects to `leal.world` (308; set by Claude with the Vercel CLI at the owner's request); 3. `INDEXNOW_KEY` in Vercel **Production only** (set by Claude the same way) | 1: the preview is behind Vercel's login, so the Rich Results Test runs on production with the first listing; 2: curl check passed (AC-17); 3: `/indexnow-key.txt` after the next production deploy | 15 merge |
| S13 | ✅ Design screenshots shared in `docs/design/` (Klook references, 2026-10-08) | ✅ Mapped in `docs/design/README.md` | — |
| S14 | ✅ OpenRouter key + model in Vercel (all 3 envs) and `.env.local` (2026-10-08). Model `dots-studio/dots-3-note-preview:free` works but is a reasoning model (empty answers when it over thinks); consider a non reasoning free model before 02b | Spec 0003 handles empty answers; task 12 tests low reasoning effort | 02b task 12 |
| S15 | ✅ **Vault secret `fx_refresh_url` added 2026-12-05** (owner, SQL editor). Was: 06b merged 2026-11-10, so this is due now: add the Supabase Vault secret `fx_refresh_url` (`https://leal.world/api/cron/refresh-rates`; dashboard → Vault, or the SQL editor: `select vault.create_secret('https://leal.world/api/cron/refresh-rates', 'fx_refresh_url');`) on the cloud project next to `reconcile_url` and `reconcile_secret` (the same `CRON_SECRET` is the bearer). Without it the site stays correct but shows no currency estimates. Also, after 06a: upload the hero image and destination images, flag featured trips, enter agency titles | Hourly rates job runs; home page content | 06b |
| S16 | ✅ 2026-11-30 (TOTP on, merged, migration applied, owner set up). **Admin two step login rollout (spec 0011), in this order:** 1. Supabase dashboard → Authentication → Multi Factor: TOTP enrollment and verification **on**, and the enrolled factor cap at 2 (one verified plus one pending); 2. merge the G2 two step PR and apply migration `admin_two_step` to the cloud project (dry run first); 3. sign in at once and set up your authenticator (any app); 4. confirm `/admin` works and the audit page shows `staff.two_step_enrolled`; 5. keep the secret key and a working terminal ready: if you lose your phone, `npm run admin:reset-two-step -- --env <file> --email <you> --production` is the way back in. Every other admin is forced through setup at their next sign in | Apply the migration when you say so; check the cloud cap and that `postgres` can delete from `auth.sessions` (dry run) | G2 |
| S17 | **Done 2026-12-29:** the Framer template's photos are replaced with the owner's Sinai photos (`src/config/brand-photos.ts`) and removed from `public/design/framer/`; only its small drawings (arrow, search, map, doodle) remain | — | 0013 |

| S18 | **Position 14 (spec 0012), cloud Auth settings.** Steps 1 to 6 reported done by the owner 2026-12-06 (6 after the merge, with a real sign in on leal.world); 7 waits for the first 00:41 UTC run. Before the merge (the migration goes live with it):<br>1. Authentication, Email provider on, with "Confirm email" on and "Secure email change" on.<br>2. "Allow new users to sign up" off, anonymous sign-ins off, no OAuth or SSO providers.<br>3. Email OTP length 8 and OTP expiry 600 seconds. Without this, every code request fails quietly.<br>4. Token verification limit left at its default; Site URL `https://leal.world`.<br>5. Resend: click and open tracking still off (S6), and the plan quota checked (the AC-9b cap fits the free plan's 100 a day).<br><br>**After the merge:**<br>6. "Require current password" on.<br>7. After the first 00:41 UTC run, check `cron.job_run_details` shows `purge-unconfirmed-tourists` succeeded. | Claude checks the dashboard values with you before the merge and runs the e2e suite on GitHub Actions | 14 merge |
| S21 | **Trip helper (spec 0038).** 1. Cloudflare account on Workers **Free**: API token with only Account, Workers AI, Read and Edit. 2. `WORKERS_AI_ACCOUNT_ID`, `WORKERS_AI_TOKEN`, and `TRIP_HELPER=admin` in Vercel (Production) and Hostinger, then redeploy. 3. Try it on a draft trip in Admin. 4. `TRIP_HELPER=on` for agencies | An agency starts from the text it has | After the merge, when the owner wants it |

Not needed for the pilot: Google Cloud Console (no Google login, no Maps), Stripe, Google Analytics.

## Bootstrap checklist (approach §9)

| Step | Status |
|---|---|
| 1 AGENTS.md + CLAUDE.md | ✅ 2026-09-26 |
| 2 project-overview with rules + document map | ✅ 2026-09-26 |
| 3 architecture / code-standards / build-plan / progress-tracker | ✅ 2026-09-26 |
| 4 docs/specs + spec 0001 | ✅ 2026-09-26 (Proposed) |
| 5 Tracer-bullet unit in build-plan "How to work" | ✅ 2026-09-26 |
| 6 Pin tooling: linter, formatter, pre-commit, CI | ✅ 2026-09-27 (position 00) |
| 7 Skills inventory | ✅ initial, in AGENTS.md |
| 8 MCP servers gated | ✅ initial, in AGENTS.md |
| 9 Starter hooks + `.env` deny rules | ✅ 2026-09-27 |
| 10 Custom review/security subagents | ✅ 2026-09-27 (`slice-reviewer`, `security-reviewer`) |
| 11 Model/effort posture | ✅ in AGENTS.md |
| 12 Check libraries for official skills | ✅ 2026-09-27: vendored `supabase` + `supabase-postgres-best-practices` @ 551274e; declined `vercel-plugin` (AGENTS.md → Skills). XPay: check at position 05 |
| 13 Independent-review checkpoint | ✅ planned as gates G1, G2 |
| 14 Design system (tokens/rules/registry) | ✅ docs from brief; code tokens at 00; build-ui skill ☐ before 02 |
