# Progress tracker

*Read at session start, update at session end. The decision log outranks general rules (precedence #2
in `project-overview.md` §6).*

## Current state

- **2026-09-26:** Bootstrap complete for docs: `AGENTS.md`, `CLAUDE.md`, `context/` (overview,
  architecture, code-standards, build-plan, progress-tracker, ui-tokens/rules/registry), spec 0001,
  brief imported to `docs/brief/`. No application code, no commits, no git remote.
- **Launch:** ~~October 7, 2026~~ → **October 21, 2026** (owner, 2026-10-07). Cut order if at risk:
  09, then 08.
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
- **2026-10-10:** Owner bought `leal.world`; app renamed Jawla → **Leal** across code and docs (tool
  names unchanged, decision log). Local Supabase logins become `admin@leal.local` / `agency@leal.local`
  at the next `npm run db:seed`; open checkout cookies from before the rename stop working (test data).
- **Next:** merge #5, then slice 05 (`/clear`, then `/develop`, spec 0004 tasks 13 to 20). Owner
  setups S1 (XPay), S5, S6, S7, and `CRON_SECRET` still open; each new preview branch needs its
  hostname on the Turnstile widget (free plan: 10).
  Target schedule in `context/build-plan.md` (3 days, a target, not a limit).

## Blockers

- ✅ `api` exposed on the cloud project (2026-10-09). `jawla-staging` must expose it too at G3.
- **Supabase CLI account:** the CLI on this machine is shared with another project (alqafila); check
  `npx supabase projects list` shows Jawla before any `db push`. On 2026-10-10 it listed only
  alqafila again; the owner signed it back in the same day.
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
  From the 02a reviews: full CSP (`img-src`, `media-src`) on top of the anti framing headers; audit
  edits to inclusions, itinerary, pickup, and texts of published trips (spec change, owner); cache or
  rate limit the public trip page; `moveTripMedia` deadlock between two admins; `nosniff` on the
  cloud Storage domain; pgTAP `013` cold start flake if it shows up in CI.

- **Top risk:** payments. Provider is now **XPay** (Individual track: national ID + payout account,
  no company registration). Before relying on it the owner confirms with XPay that an individual
  account may collect money that belongs to agencies (marketplace), plus fees, payout timing, and
  live refunds through the API. That is also a legal and tax question for the owner.
- Pre-launch, PR previews and production share the Jawla DB (owner decision). Everything in it is
  test data until gate G3, which wipes it and creates staging. No real data may enter it before G3.
- Free plans (owner decision): upgrade to paid at G3, then turn on Supabase Auth "leaked password
  protection" (HaveIBeenPwned check; Pro plan only, flagged by the cloud advisor 2026-10-08). The 7-day pause **already happened once**
  (found 2026-10-07): if the DB idles a week again, previews and prod lose their database until
  restored. Vercel Hobby's terms are non-commercial.
- **Schedule:** 13 positions in 14 days. Every position must stay thin; cut 09 then 08 early rather
  than late.

## Decision log

Newest first. **Owner** = decided by the owner (chat or brief). **Default** = chosen by Claude, in force
until the owner overrides it (ratifying spec 0001 ratifies the scaffold defaults).

| Date | Decision | By | Where |
|---|---|---|---|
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
| Q1 | **Skill clash:** user-level `/scope` tracks feature status in `docs/scope/`; this project tracks order in `build-plan.md`. Until decided: build-plan is authoritative, don't run `/scope` | Any `/scope`, `/develop` run |
| Q24 | **XPay for a marketplace:** may an Individual account collect money that belongs to agencies? Fees, payout timing, live refunds by API? (owner asks XPay; question list and answer log in `docs/xpay-support-brief.md`, written 2026-10-10) | 05 live |
| Q22 | **Legal pages** (terms, privacy, refund/cancellation policy, contact): not in the brief, but gateways usually require them before live approval. Add as a position? Who writes the text? | XPay live review |
| Q7 | ~~Resolved for 05 (owner 2026-10-09): secret link only.~~ Reference + email/phone lookup comes with 10 | 10 |
| Q14 | Refund execution for customer cancellations (10): manual in the XPay dashboard or via the API? (System refunds in spec 0004 already use the API, with a manual fallback) | 10 |
| Q17 | Admin cancels a whole departure that has bookings: auto-cancel them as `ADMIN_CANCELLED`/`AGENCY_CANCELLED` with full refund? (Spec 0004 refuses the cancel while seats are sold or held) | 10 |

## Owner setup checklist

Accounts, billing, terms, and secrets are the owner's to handle; Claude never creates accounts, accepts
terms, adds payment methods, or reads/pastes secret keys. Secrets go straight into Vercel env
(`vercel env add` / dashboard), GitHub (`gh secret set`), and local `.env.local`, never into chat.
Public values (Supabase URL/anon key, Sentry DSN, PostHog key, Turnstile site key) may be shared in chat.

| # | Action (owner) | Then Claude | Blocks |
|---|---|---|---|
| S1 | **XPay** (2026-10-10): sign up at app.xpay.app (test mode), register the webhook endpoint `https://leal.world/api/webhooks/xpay` (after S5 attaches the domain; else `jawla-coral.vercel.app`) with the six events listed in spec 0004, add the test secret key, the webhook signing secret, and `PAYMENT_PROVIDER=xpay` to Vercel env (key and secret also in `.env.local`); check the open XPay facts in spec 0004 Follow-up; then submit the Individual live application. Ask XPay Q24. Also generate `APP_HMAC_SECRET` and `CRON_SECRET` in Vercel, and after slice 05 merges add Supabase Vault secrets `reconcile_url` and `reconcile_secret` | XPay adapter in test mode at 05 | 05 |
| S2 | ✅ Vercel project `jawla` on **Hobby** (owner: free for now), GitHub connected, CLI linked. Reconnect the Vercel connector to the personal scope `moaz-allam-4163s-projects` (still 403 on 2026-10-07). Production alias is `jawla-coral.vercel.app`; `jawla.vercel.app` belongs to someone else | ✅ previews deploy; `fra1` pinned | — |
| S3 | ✅ Org + project "Jawla" (ref `ulfnkgkmlmegqrciciqe`, Frankfurt) on **Free**, CLI logged in + linked, connector sees it. Staging deferred to launch (decision log) | At G3: create `jawla-staging`, repoint Vercel Preview env | G3 |
| S4 | Confirm GitHub repo name + private + personal/org | Create repo via `gh`, branch protection requiring CI | 00 (AC-13) |
| S5 | ✅ Domain **`leal.world`** bought (2026-10-10). Still to do: add it to the Vercel project `jawla` as the production domain (Settings → Domains; then `VERCEL_PROJECT_PRODUCTION_URL` becomes `leal.world`, redeploy), add `leal.world` to the Turnstile widget hostnames, verify it in Resend (S6: SPF, DKIM, DMARC records at the registrar) | Production URLs, emails from `bookings@leal.world`, Vault `reconcile_url` = `https://leal.world/api/cron/reconcile-payments` | 05 email, launch |
| S6 | Create Resend account, verify domain, add API key to Vercel env | Email door + Supabase Auth SMTP | 05 |
| S7 | WhatsApp Business number | Support links (position 12) | 12 |
| S8 | ✅ Sentry EU org `jawla-i1` / project `jawla`; Vercel integration added DSN + auth token; connector reads `jawla-i1` (2026-10-07). **Revoke the wizard token printed in chat** (Sentry → Settings → Auth Tokens), unconfirmed | ✅ `@sentry/nextjs` wired 2026-09-27 (PII-safe, DSN from env, error-only replay) | — |
| S9 | ✅ PostHog project (US cloud), created by the Vercel integration: org **Jawla**, project 631004 (key `phc_twU…`). Connector reconnected to it 2026-10-08; production sends `$pageview`, `$exception`, `$rageclick`. Unused Nuxt/Vite/`PUBLIC_` copies in Vercel env may be deleted. **Consider:** project setting "Discard client IP data" is off (`anonymize_ips: false`), so tourist IPs are stored (rule 3) | Client init exists (wizard); proxy, masked replay, OTel logs at position 00 | 00 |
| S10 | Create Cloudflare account, Turnstile widget, add secret to Vercel env | Bot check on start-checkout | 04 |
| S11 | Create Better Stack or UptimeRobot monitor → your phone | Health endpoint | G1 |
| S12 | After launch: Google Search Console, verify domain via DNS, submit sitemap | Sitemap route | Post-launch |
| S13 | ✅ Design screenshots shared in `docs/design/` (Klook references, 2026-10-08) | ✅ Mapped in `docs/design/README.md` | — |
| S14 | ✅ OpenRouter key + model in Vercel (all 3 envs) and `.env.local` (2026-10-08). Model `dots-studio/dots-3-note-preview:free` works but is a reasoning model (empty answers when it over thinks); consider a non reasoning free model before 02b | Spec 0003 handles empty answers; task 12 tests low reasoning effort | 02b task 12 |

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
