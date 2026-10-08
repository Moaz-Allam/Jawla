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
- **Next:** spec for position 02 (trips) with `/architect`. Open question Q11 (media storage) blocks it.

## Blockers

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

- **Top risk:** company registration in progress → Paymob live keys may not arrive before October 21.
  Q5 (approved fallback) must be settled before position 05. The adapter + fake provider lets 01–04
  proceed.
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
| 2026-09-26 | Placeholder brand: "Jawla" (en) / "جولة" (ar), in `src/config/brand.ts` | Owner (ar form: Default) | spec 0001 |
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
| Q2 | Approve/amend the candidate rules in project-overview §4 (verified payment callback only, booking access token, no client secrets, escaped content) | 04, 05, 10 |
| Q11 | Media: Supabase Storage + Next.js image optimization, or a media CDN (Cloudinary etc.)? Video hosting? | 02 |
| Q15 | Child pricing: brief collects adult/child but prices "× number of travelers". Same price for children? | 04 |
| Q16 | Departure timezone: always `Africa/Cairo`? | 03 |
| Q5 | **Payment fallback if Paymob live keys aren't approved by launch** (company registration in progress): e.g. admin-confirmed manual payment (InstaPay/bank transfer) with the booking held as `PAYMENT_PENDING`? Needs owner + legal sign-off; interacts with rule 1 (how long seats stay held) | 05 |
| Q22 | **Legal pages** (terms, privacy, refund/cancellation policy, contact): not in the brief, but gateways usually require them before live approval. Add as a position? Who writes the text? | Paymob live approval |
| Q23 | Rate-limit store for start-checkout and booking access: Upstash Redis (Vercel Marketplace) or a Postgres table? | 04 |
| Q13 | Payment confirmed after the 10-min hold expired (tourist slow at gateway): auto-confirm if seats still free, else refund? | 05 |
| Q7 | Tourist booking access: magic link, booking ref + email/phone, or both? | 10 |
| Q14 | Refund execution: manual in provider dashboard, or via provider API? | 10 |
| Q17 | Admin cancels a whole departure: auto-cancel its bookings as `ADMIN_CANCELLED`/`AGENCY_CANCELLED` with full refund? | 03/10 |

## Owner setup checklist

Accounts, billing, terms, and secrets are the owner's to handle; Claude never creates accounts, accepts
terms, adds payment methods, or reads/pastes secret keys. Secrets go straight into Vercel env
(`vercel env add` / dashboard), GitHub (`gh secret set`), and local `.env.local`, never into chat.
Public values (Supabase URL/anon key, Sentry DSN, PostHog key, Turnstile site key) may be shared in chat.

| # | Action (owner) | Then Claude | Blocks |
|---|---|---|---|
| S1 | Apply to Paymob (sandbox now, live when company registration completes) | Integrate sandbox at 05 | 05 live |
| S2 | ✅ Vercel project `jawla` on **Hobby** (owner: free for now), GitHub connected, CLI linked. Reconnect the Vercel connector to the personal scope `moaz-allam-4163s-projects` (still 403 on 2026-10-07). Production alias is `jawla-coral.vercel.app`; `jawla.vercel.app` belongs to someone else | ✅ previews deploy; `fra1` pinned | — |
| S3 | ✅ Org + project "Jawla" (ref `ulfnkgkmlmegqrciciqe`, Frankfurt) on **Free**, CLI logged in + linked, connector sees it. Staging deferred to launch (decision log) | At G3: create `jawla-staging`, repoint Vercel Preview env | G3 |
| S4 | Confirm GitHub repo name + private + personal/org | Create repo via `gh`, branch protection requiring CI | 00 (AC-13) |
| S5 | Domain (placeholder OK): free via paid Vercel Pro, or `.com` via Cloudflare Registrar | DNS for Vercel + Resend (SPF/DKIM/DMARC) | 05 email, launch |
| S6 | Create Resend account, verify domain, add API key to Vercel env | Email door + Supabase Auth SMTP | 05 |
| S7 | WhatsApp Business number | Support links (position 12) | 12 |
| S8 | ✅ Sentry EU org `jawla-i1` / project `jawla`; Vercel integration added DSN + auth token; connector reads `jawla-i1` (2026-10-07). **Revoke the wizard token printed in chat** (Sentry → Settings → Auth Tokens), unconfirmed | ✅ `@sentry/nextjs` wired 2026-09-27 (PII-safe, DSN from env, error-only replay) | — |
| S9 | ✅ PostHog project (US cloud), created by the Vercel integration: org **Jawla**, project 631004 (key `phc_twU…`). Connector reconnected to it 2026-10-08; production sends `$pageview`, `$exception`, `$rageclick`. Unused Nuxt/Vite/`PUBLIC_` copies in Vercel env may be deleted. **Consider:** project setting "Discard client IP data" is off (`anonymize_ips: false`), so tourist IPs are stored (rule 3) | Client init exists (wizard); proxy, masked replay, OTel logs at position 00 | 00 |
| S10 | Create Cloudflare account, Turnstile widget, add secret to Vercel env | Bot check on start-checkout | 04 |
| S11 | Create Better Stack or UptimeRobot monitor → your phone | Health endpoint | G1 |
| S12 | After launch: Google Search Console, verify domain via DNS, submit sitemap | Sitemap route | Post-launch |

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
| 12 Check libraries for official skills | ✅ 2026-09-27: vendored `supabase` + `supabase-postgres-best-practices` @ 551274e; declined `vercel-plugin` (AGENTS.md → Skills). Paymob: check at position 05 |
| 13 Independent-review checkpoint | ✅ planned as gates G1, G2 |
| 14 Design system (tokens/rules/registry) | ✅ docs from brief; code tokens at 00; build-ui skill ☐ before 02 |
