# AGENTS.md

**Leal** (`leal.world`): pilot marketplace connecting tourists with Egyptian tourism agencies: browse, compare, hold seats,
pay in EGP, instant confirmation. Launch **December 6, 2026** (owner, 2026-12-05; November 28 passed): 14 (tourist accounts), 13, and G3 (live XPay keys and webhook, test data wiped) before it.
XPay test mode verified end to end 2026-12-05; the XPay account is approved for live payments. Priority: working
transactions > perfect design > advanced features.
Product brief: `docs/brief/pilot-features.md`.

## Status

Position 00 (scaffold) merged 2026-09-27, gate G0 passed. Position 01 (staff auth, roles, agencies,
audit log; spec 0002) merged 2026-10-08 after fresh security and slice reviews (`docs/reviews/`).
Positions 02 to 04 merged. Position 05 (XPay payment, confirmation, emails; spec 0004 slice 05, with
the G1 security fixes and the Leal logo) merged 2026-10-12 (PR #9); its migration `payments` is on the
cloud project. The owner reported the XPay, `CRON_SECRET`, Resend, and Vault steps (S1, S6) done on
2026-10-12. **XPay test mode verified end to end on 2026-12-05** (spec 0015 AC-7): the owner's new XPay
account, a paid booking confirmed through the signed webhook, a decline, and a refund. Position 06 (discovery pages, search, display
currency; spec 0005 in two slices): slice 06a merged 2026-10-14 (PR #11, after verify and a fresh
review; its migrations `discovery` and `site_settings_read_grants` are on the cloud project); slice 06b
merged 2026-11-10 (PR #14, on the local merge gate; its migration `display_currency` is on the cloud
project; the owner added the Vault secret `fx_refresh_url` on 2026-12-05, S15). Terms and
privacy pages merged 2026-11-07 (PR #13). Position 08a (agency pages; spec 0006 slice 08a) merged
2026-11-19 (PR #16, after fresh slice and security reviews in `docs/reviews/`; migrations `agency_media`
and `agency_contact_rule_names` are on the cloud project). Position 07 (agency portal; spec 0007) merged 2026-11-19
(PR #17, after fresh slice and security reviews; migration `agency_portal` is on the cloud project).
Position 09 (comparison; spec 0008) merged 2026-11-19 (PR #20, after fresh slice and
security reviews; no migration). Position 08b (agency verification and the Verified Provider mark; spec 0006
slice 08b) merged 2026-11-20 (PR #21, after fresh reviews; migration `agency_verification` is on the cloud
project; wording owner approved 2026-11-20; follow-up migration `verification_approval_requires_checks`:
Approved needs every requirement checked). Position 11 (admin operations; spec 0009) merged 2026-11-29
(PR #23, after fresh reviews and the first green CI since the repo went public; migration
`admin_operations` is on the cloud project). The November 28 launch date passed; the new date is December 6, 2026.
Position 12 (support links and analytics audit; spec 0010) merged 2026-11-29 (PR #24; no migration;
AC-7 live PostHog check passed 2026-12-05). Gate G2's admin two step login (spec 0011) merged 2026-11-30
(PR #26, after fresh slice and security reviews and their fixes; migration `admin_two_step` is on the
cloud project, applied by the Supabase GitHub integration on the merge; the owner set up their
authenticator the same day). Customer pages redesign (spec 0013, Travelio taste, owner 2026-11-30)
merged 2026-12-05 (PR #29): customer routes moved to `src/app/[locale]/(public)/` with
scoped tokens (`ui-tokens.md` → Public surface); on the same branch, spec 0014 (agencies upload their own logo, photos, and videos from the portal; migration `agency_self_media`; merged 2026-12-05 in PR #29; security review fixes merged 2026-12-05 in PR #30, migration `agency_upload_limits` on the cloud project). Spec 0015 (XPay test mode end to end, no polling, `xpay:check`) merged 2026-12-05 in PR #31. Gate G2 passed 2026-12-05 (spec 0010 AC-7 live PostHog check; PostHog discards client IPs). Position 14 (tourist accounts; spec 0012) merged 2026-12-06 (PR #33, CI green, after fresh slice and security reviews and their fixes); its migration `tourist_accounts` went live with the merge, after the owner set the cloud Auth settings (tracker S18); the owner turned "Require current password" on after it (2026-12-06). Position 14b (account menu, `/sign-in`, Settings, currency window with 31 currencies; spec 0016, owner design request 2026-12-06) merged 2026-12-06 (PR #34, CI green, after fresh slice and security reviews and their fixes); its migration `account_settings` is on the cloud project. Position 13 (launch; spec 0017: `docs/launch-checklist.md`, G3 wipe scripts `scripts/g3/`, console fix) merged 2026-12-06 (PR #35, CI green, no migration; console fix checked live), the owner's launch steps in `docs/launch-checklist.md` open; owner: launch 2026-12-06 regardless, wipe all but the admin, one real payment refunded, no staging (the current project is production), Vercel stays on Hobby. Position 15 (search visibility: JSON-LD, Arabic trip and destination text, IndexNow, `docs/seo-plan.md`; spec 0018) merged 2026-12-06 (PR #36, CI green, after fresh slice and security reviews and their fixes); its migration `arabic_content` was applied to the cloud project before the merge (owner's choice); `jawla-coral.vercel.app` redirects to `leal.world` (308) and `INDEXNOW_KEY` is set in Vercel Production. Its follow up (share image `/share-image.png` for pages without a photo, longer titles and descriptions; owner's Ahrefs audit) merged 2026-12-07 (PR #38, no migration); Search Console verified and the sitemap submitted 2026-12-07. Showcase listings (owner, 2026-12-08): 2 sample agencies and 12 bookable trips are live on production for demos while XPay is in test mode (`npm run showcase:erase` before live keys; no Verified mark). Position 16 (spec 0019: owner's customer feedback round 2026-12-10: home and trip page changes, no seat counts on customer pages, saved checkout details for signed in tourists, cancellation requests that an admin confirms or declines, a request sent with the booking link also emailed to the booking's address) merged 2026-12-10 (PR #40, CI green, after fresh slice and security reviews and their fixes); its migration `customer_requests` was applied to the cloud project before the merge (owner's choice). The owner's second round the same day (3 word header slogan, destinations in one scrolling row, no flowers, the trip title beside the booking card with the prices in it, "More trips" at full width) went straight to CI and merge without a review round (owner's choice); a third round (destinations arrows, no price block in the booking card, the phone Menu back) merged 2026-12-10 (PR #42). Spec 0020 (sign in from the confirmation email: a once only, 1 hour "Sign in and save my details" button that names the email, lands home, and saves the booking's details; "Explore destinations" with no confirmed trip) merged 2026-12-10 (PR #43, CI green, after fresh slice and security reviews and their fixes; the security review's login CSRF finding is fixed); its migration `booking_sign_in_link` went live with the merge; the CI e2e job runs on `ubuntu-24.04`. Spec 0021 (the "Send code" email carries the code only, closing the same login CSRF gap; owner 2026-12-11) merged 2026-12-12 (PR #44; no migration). Agency self service (owner 2026-12-11, no spec: agencies edit their profile text and run their own trips, media, and departures; unlimited seats per trip; admins hide trips) merged 2026-12-11 (PR #46, before CI and reviews, owner's choice; migration `agency_self_service`); review fixes merged 2026-12-12 (PR #47, CI green, after fresh reviews; migration `agency_self_service_fixes`). Spec 0023 (staff sign in security: show password, a lock after repeated wrong passwords, forgot password for admins and agencies, optional two step sign in for agencies, recovery codes, a new device email, sign out of other sessions; owner 2026-12-12; migration `staff_sign_in_security`) merged 2026-12-13 (PR #56, CI green, after fresh slice and security reviews by agents and their fixes, reported in chat, not filed in `docs/reviews/`; the migration went live with the merge); its follow up (a temporary password clears the lock, admins' security emails get their own budget, live sessions for the user callable staff login functions and recovery codes only at aal1; migration `staff_sign_in_hardening`, on the cloud project) merged 2026-12-13 (PR #57). Spec 0022 (customer reviews of trips and agencies, owner 2026-12-11; migrations `customer_reviews` and `customer_reviews_followups`, on the cloud project; a reviews switch, off until the owner turns it on after G3) merged 2026-12-12 (PR #45). The owner's feedback round of 2026-12-21 (no spec: legal draft notes removed, `/cancellation-policy`, Arabic search and suggestions, picker kept across a language switch, a shorter hero, trip transport, map link, audience, and minimum age, Arabic plurals; migration `trip_transport_and_audience`) merged 2026-12-21 (PR #60, checks and pgTAP green; the migration went live with the merge); its e2e follow up (three tests updated for the new labels, the kept picker choice, and cached pages, the browser drops a cached rate past the 3 day limit, and the date picker reads live seats on open) merged 2026-12-21 (PR #61, CI green; no migration). Spec 0024 (a price per date; migration `date_prices`) and spec 0025 (optional activities and notes; migration `optional_activities_and_notes`), owner 2026-12-21, merged 2026-12-21 (PR #63, CI green, after fresh slice and security reviews and their fixes; both migrations went live with the merge). Spec 0027 (media on Cloudflare R2, owner 2026-12-12; was numbered 0021 on its branch; migrations `cancellation_requests_fk_indexes` and `media_on_r2`, renamed to run after every live migration and rebased on the live guards 2026-12-22) merged 2026-12-22 (PR #53, local checks and pgTAP green, GitHub Actions refused for billing; both migrations went live with the merge); the owner's R2 token and the five R2 variables are on Hostinger and Vercel (Production); the 42 files uploaded after the first copy were copied by the admin Home page's "Copy files to R2" (61 of 61 in R2). The SEO and GEO plan's code part (IndexNow on date, price, media, and agency profile changes; sitemap dates from `api.trip_last_changes`, migration `trip_last_changes`; `priceValidUntil` and `offerCount`) is in `docs/seo-plan.md` §6. **Main is frozen from 2026-12-22** (launch steps done, owner): fixes only, each through a PR (`docs/launch-checklist.md` §9); the owner lifted the freeze for spec 0031 (2026-12-28). Spec 0031 (one standard trip listing: a closed question form instead of free text, group size, photo boxes with an admin check, Admin → Photo check and Trip lists; migration `standard_trips`, live with the merge) merged 2026-12-28 (PR #80, CI green); fresh slice and security reviews the same day confirmed 11 problems, fixed in PR #81, merged 2026-12-28 (CI green; migration `standard_trips_review_fixes`, live with the merge). Spec 0032 (promo codes, owner 2026-12-30: admin codes with a percent off, one per booking and one use per customer, Leal pays the discount; migration `promo_codes`, applied to the cloud project before the merge, owner's choice) merged 2026-12-30 (PR #88, CI green); Terms v1.4 adds section 10.1 on promo codes (owner 2026-12-30). Spec 0033 (custom trips, owner 2026-12-30: a signed in customer asks for a trip, agencies send offers, one is booked): slices A (PR #89, migration `custom_trip_requests`) and B (PR #91, migration `custom_trip_offers`) merged 2026-12-30, both live; slice C (book and pay, PR #93, migration `custom_trip_bookings`) merged 2026-12-30, live; slice D (emails, Admin → Custom trips, ways in from customer pages, privacy text, sign in codes 30 a day; PR #94, migration `custom_trip_emails`) merged 2026-12-30 (CI green with the first end to end run of custom trips), live; the switch stays off until the owner has tried it with one agency. Spec 0034 (trip form changes and add-ons priced by each traveler's nationality, owner 2026-12-30; migration `trip_form_add_ons`, after slice D's, with its `guard_bookings` change ported) merged 2026-12-30 (PR #95, CI green), live. Spec 0035 (trip form second round, owner 2026-12-31: several departure cities picked at checkout, "Other, please specify" for stays and places, typed activities with a description and no Leal check, required activities paid online, no entry ticket or main place questions, photos of any shape; migration `trip_form_round_2`) merged 2026-12-31 (PR #97, CI green), live. Spec 0039 (trip form third round, owner 2026-12-31: an overnight plan by days with its places in order, no length of stay on public trips, activity prices in EGP, USD or EUR charged in pounds at the stored rate on the hold, whether travelers choose an activity asked right after its name; Terms v1.6 adds a paragraph to 10.2; migration `trip_form_round_3`) merged 2026-12-31 (PR #104, CI green), live. Spec 0040 (trip form fourth round, owner 2027-01-02 from an agency's notes: a public trip's plan is its days with no places, each activity picked from Leal's list or typed in up to 10 words with its price questions right after it and an optional description, no shop or drinks questions, a meeting point of the agency's own with a Google Maps link, photos day by day with one rule; custom offers keep their places; migration `trip_form_round_4`) is on `claude/trip-form-round-4`, not merged. Spec 0038 (trip chat helper, owner 2026-12-31, main freeze lifted for it: an agency pastes its trip, an AI reads it, and the form's own rules ask for the rest; no migration) merged 2026-12-31 (PR #100), live for admins only (`TRIP_HELPER=admin`); the owner's change the same day (what was read goes into the form at once with no approvals, the preview is the check, a real chat look) merged 2026-12-31 (PR #102, CI green; no migration), live for admins. Next: the owner's launch steps and G3, then with the first real listings the owner's `docs/seo-plan.md` §1 steps (trip page indexing, Bing, Arabic text) and the trip page Rich Results Test and PageSpeed. Target schedule 3 (owner, 2026-11-19): 08a by 11-20
(done 11-19), 07 by 11-22 (done 11-19), 09 by 11-24 (done 11-19; `context/build-plan.md`). Auth model, admin two step login, and the reusable audit pattern:
`context/architecture.md` → Staff auth; trips, media, and public reads → Trips and media; the trip form, photo check, and lists → Standard trips (spec 0031); payments →
Checkout, payment, and booking; home, listing, and destination pages → Discovery pages; currency
estimates → Display currency; date prices → Departures and live seats (spec 0024); agency list, profile, and media → Agency pages; verification and the mark → Agency verification; agency portal and seat control → Agency portal; comparison → Comparison; admin operations → Admin operations; support links, events, and the e2e PostHog sink → Support links and analytics; tourist sign in and My bookings → Tourist accounts; account menu, sign in page, and Settings → Account menu, sign in page, and Settings; structured data, Arabic text, and IndexNow → Search visibility; saved checkout details and cancellation requests → Saved details and cancellation requests; sign in from the confirmation email → Sign in from the confirmation email (spec 0020); reviews, replies, and the review email → Customer reviews; the optional password and saved cards → Tourist password and saved cards (spec 0029); promo codes → Promo codes (spec 0032); custom trips → Custom trips (spec 0033); the trip chat helper → Trip helper (spec 0038). Current state and open
questions: `context/progress-tracker.md`.

## Stack (pinned exactly; installed at position 00, spec 0001)

| | |
|---|---|
| Runtime / PM | Node 24 LTS, npm 11 with exact pins (`.npmrc` `save-exact=true`; never `^`/`~`) |
| App | next 16.5.3 (App Router; from 16.3.6 on 2026-12-12 for the critical Next.js advisories: image optimization RCE and SSRF, `use cache` leaks, server action DoS; 16.5.1 → 16.5.3 on 2026-12-30 for the image optimization, HEAD handling, Server Action, `distDir`, proxy query, and prefetch advisories), react 19.3.0, react-dom 19.3.0, TypeScript 6.0.3 (not 7: typescript-eslint caps `<6.1.0`) |
| Data | Supabase (Postgres, Auth, RLS, Storage): @supabase/supabase-js 2.117.2, @supabase/ssr 0.12.7, supabase CLI 2.118.0 (devDep) |
| Media files | Cloudflare R2 bucket `leal-media` (owner 2026-12-12, spec 0027; free tier), public at `https://pub-c0ef702e6d6e4d5ab6185508ecdc6856.r2.dev` (`NEXT_PUBLIC_MEDIA_BASE_URL`). SigV4 with `node:crypto`, no SDK. Doors: `src/lib/storage/r2-location.ts` (account, bucket, local endpoint) and `src/lib/storage/r2.ts` (the token's keys), lint enforced; the ledger `private.media_objects` holds what the database checks. Local, CI, and e2e: Supabase Storage's S3 endpoint stands in. Supabase Storage keeps only the private `verification` bucket |
| AI (trip helper only) | Cloudflare Workers AI, model `@cf/openai/gpt-oss-120b`, REST with `fetch`, no SDK (owner 2026-12-31, spec 0038). The Cloudflare account must stay on Workers **Free**: past 10,000 neurons a day calls are refused, on Paid they are billed. Door: `src/lib/ai/`. `TRIP_HELPER` (empty off, `admin`, `on`), `WORKERS_AI_ACCOUNT_ID`, `WORKERS_AI_TOKEN`. Local, CI, and e2e: a fake; tests never call the model |
| Validation / UI | zod 4.6.7 (from 4.6.5 on 2026-12-12, memory exhaustion advisory), tailwindcss 4.3.3 + @tailwindcss/postcss 4.3.3 (tokens in `src/app/globals.css` `@theme`), Inter (Latin) + Cairo (Arabic) via next/font, server-only 0.0.1 |
| i18n | next-intl 4.17.5 (from 4.14.7 on 2026-12-30: Accept-Language DoS, proxy pathname bypasses, open redirects). English (default, unprefixed) + Arabic RTL (`/ar`). Strings only in `messages/*.json`; logical Tailwind classes only (`ms-`/`me-`/`ps-`/`pe-`/`text-start`), never `ml-`/`mr-`/`text-left` |
| Hosting / CI | **Moving to Hostinger** (owner 2026-12-21: Hostinger Node.js app as main host, Cloudflare free in front, Vercel kept as standby from the same `main`; `DEPLOY_ENV` and `SITE_HOST` stand in for Vercel's own variables; see `docs/hosting-hostinger.md`). Vercel project `jawla` on **Hobby** (connected to GitHub; functions pinned to `fra1` in `vercel.json`) + Supabase project "Jawla" (`ulfnkgkmlmegqrciciqe`, Frankfurt) on **Free**; both free by owner decision 2026-09-27; at launch Vercel stays on Hobby (owner 2026-12-06, risk accepted) and Supabase stays on Free (owner 2026-12-12: always Free; no daily backups, pauses after a week idle). GitHub Actions CI. **PR previews share the production DB** (no staging: the current project is production, owner 2026-12-06; previews keep the XPay test keys). Never book, pay, or sign in as staff on a preview; gate G3 wipes the pre-launch test data (`scripts/g3/`) |
| Tests | vitest 5.1.2 (from 5.0.2 on 2026-12-30, @vitest/mocker and dev server advisories), pgTAP (`supabase test db`), @playwright/test 1.63.0 |
| Quality | eslint **9.39.5** (not 10: eslint-config-next's bundled eslint-plugin-react 7.37.5 breaks on 10), eslint-config-next 16.5.3 (matches next; brings typescript-eslint, 8.79.0 in `package-lock.json`), prettier 3.9.9, husky 9.1.7 + lint-staged 17.6.0 (pre-commit) |
| Admin charts | recharts 3.11.3 and its peer react-is 19.3.0 (admin dashboard plan, phase 2, 2026-12-22; MIT; used only by `src/components/admin/charts/`, so only admin pages load it) |
| SEO | schema-dts 2.1.0 (devDependency, types only, for the JSON-LD builders; position 15, spec 0018; it brings schema-dts-lib 1.1.0, locked in `package-lock.json`). `INDEXNOW_KEY` (Production only, public by protocol) is read only in `src/lib/seo/indexnow.ts` (lint enforced) |
| Services | XPay (EGP; owner decision 2026-10-09; test mode first, Individual track live; Paymob possible later behind the adapter), Resend (email + Supabase Auth SMTP), Sentry (EU; @sentry/nextjs 11.30.0, from 11.9.0 on 2026-12-31 for the glob and minimatch advisories; never force glob 15 under it: its build plugin then fails the Hostinger webpack build with a source map upload, which CI does not run), PostHog (US cloud: posthog-js 1.434.15, its dompurify locked at 3.5.1 in `package-lock.json` (2026-12-12, DOMPurify advisories; 1.434.15 allows `^3.4.13`); posthog-node 5.54.1 installed at position 05 for server events; OTel logs: @opentelemetry/sdk-logs 0.223.3, @opentelemetry/exporter-logs-otlp-http 0.223.3, @opentelemetry/api-logs 0.223.3, @opentelemetry/resources 2.12.2, from 0.222.0 and 2.11.0 on 2026-12-30 for the host detector and baggage DoS advisories), Cloudflare Turnstile, uptime monitor, Vercel Web Analytics + Speed Insights (@vercel/analytics 2.0.1, @vercel/speed-insights 2.0.0; added by Vercel bot PRs #7/#8, kept by owner 2026-10-11; mounted in `src/app/[locale]/layout.tsx`). Database jobs (Supabase pg_cron + pg_net, secrets in Vault, cloud project only): `purge-abandoned-checkouts` daily, `reconcile-payments` hourly at minute 7 (calls `/api/cron/reconcile-payments` with `CRON_SECRET` only when `private.recheck_has_work()` finds work, since 2026-12-17; owner step S6), and `refresh-fx-rates` hourly at minute 25 (calls `/api/cron/refresh-rates` with the same bearer once Vault has `fx_refresh_url`, only after the feed's next update time; owner step S15). Vercel CPU (owner 2026-12-17, Hobby's 4 hours a month): background jobs call the app only with work, customer pages are cached, see `context/architecture.md` → Caching and CPU. Other SDK versions pinned at the position that adds them |
| Decided 2026-10-09 | XPay as provider (no manual fallback), rate limits in a Postgres table. Q24 answered 2026-12-05; Q22 closed 2026-12-21 (Cancellation and Refund Policy page) |
| Decided 2026-10-12 | Position 06 (spec 0005): destination routes, featured flag, admin hero and destination images, listing filtered in TypeScript. **Guest display currency** (an estimate under the EGP price; EGP is always charged and shown; overrides brief §40) from ExchangeRate-API Open Access, no key, refreshed hourly by pg_cron (slice 06b) |

Never add a dependency without pinning its exact version and recording it here.

## Commands

| Command | Does |
|---|---|
| `npm run dev` | Dev server on :3000. Needs local env first (`db:start`, `db:env`) |
| `npm run build` / `npm run start` | Production build (uploads Sentry source maps if `SENTRY_AUTH_TOKEN` set) / serve it. Any production build outside Vercel counts as a deployment (fake payments refused, `__Host-` cookies) unless `LEAL_LOCAL_RUN=1`: set it only for a local `next start`, never on Vercel |
| `npm run typecheck` | `tsc --noEmit` (strict) |
| `npm run lint` | ESLint, incl. rule-4 single-door rules |
| `npm run lint:rtl` | Fails on physical-direction Tailwind classes (`ml-`, `text-left`...) in `src/` |
| `npm run format` / `format:check` | Prettier (markdown excluded) |
| `npm test` | Vitest unit tests |
| `npm run test:e2e` | Starts local Supabase if needed, builds with LOCAL values, seeds random per run passwords, runs Playwright at 390px (EN + AR). `-- --skip-build` reuses the last build (only if it was made by this command). Locally pass `-- --workers=2`: more workers time out under load |
| `npm run db:seed` | LOCAL only: admin `admin@leal.local` (with a verified authenticator on the fixed public test key it prints), "Demo Agency" + its login; prints new passwords (or uses `SEED_ADMIN_PASSWORD` / `SEED_AGENCY_PASSWORD`) |
| `npm run admin:create -- --env <file> --email <e> --name <n> [--production]` | Owner: creates an admin (first one on a project). Prints the target host; needs `--production` for a cloud project; prints the temporary password once |
| `npm run xpay:check -- --env <file> [--live]` | Owner: read only check of the XPay account behind a key (spec 0015): key accepted and in test mode (with `--live` at G3: a live key and an account approved for live payments), card and ValU for EGP, webhook endpoint and its 7 events. Never prints a key; exits 1 on a failed check |
| `npm run xpay:saved-cards -- --env <file> [--resume \| --forget]` | Owner: tries what saved cards assume about XPay (spec 0029 AC-A8), in XPay **test mode only** (refuses a live key): a payment that saves a card, a second one that offers it, and forgetting it. Run it before `SAVED_CARDS` is ever switched on |
| `npm run showcase:seed -- --local \| --production` / `showcase:erase -- --local \| --production [--with-destinations]` | Showcase listings for demos (owner, 2026-12-08; `scripts/showcase/`): seed adds 2 sample agencies, 12 published trips with photos and departures, and the destination photos and Arabic names; erase removes exactly those rows and files plus any bookings, payments, and agency logins on them (destination photos only with the flag). Runs through the Supabase CLI login; `--production` checks the linked project is Leal's and reads the R2 settings from `--env <file>` (spec 0027: files go to R2, recorded in the media ledger). Erase before live XPay keys (`docs/launch-checklist.md` §5) |
| `npm run destinations:photos -- --local \| --production [--env <file>] [--replace]` | Owner: sets the destination photos in `scripts/destination-photos/data.mjs` (Wikimedia Commons, shrunk to 2400px JPEG under 5 MB) with their credits (spec 0026). Same CLI login and linked project check as the showcase script; skips a destination with another image unless `--replace`; needs migration `destination_image_credit`; uploads to R2 and records the media ledger, so `--production` reads the R2 settings from `--env <file>` (spec 0027) |
| `npm run admin:reset-two-step -- --env <file> --email <e> [--production]` | Owner: restores an admin, or an agency login with two step sign in on (spec 0023), who lost their authenticator (spec 0011): deletes their factors, ends their sessions, then audits. Prints the target host; needs `--production` for a cloud project. They set up again at next sign in |
| `npm run db:start` / `db:stop` | Local Supabase in Docker, ports **553xx** (careery's stack keeps 543xx) |
| `npm run db:env` | Writes LOCAL Supabase URL/keys to `.env.development.local` (dev never hits prod) |
| `npm run db:reset` | Re-apply `supabase/migrations/` to the local DB |
| `npm run test:db` | pgTAP tests in `supabase/tests/database/` |
| `npm run db:types` | Regenerate `src/lib/supabase/database.types.ts` from the local DB |

CI (`.github/workflows/ci.yml`) runs typecheck, lint, lint:rtl, format:check, test, build, test:db,
and test:e2e on GitHub's runners on every PR and on `main`. **Merges rely on these remote checks**, not
a local run (owner, 2026-11-19; replaces the local Docker merge gate of 2026-11-10). Start local Docker
(local Supabase) only when a task really needs it: a migration and its pgTAP tests, `db:types`, or the
dev server against the local DB. GitHub Actions did not start on the private repo (billing) until
2026-12-06, when it ran on `main` while private (PR #36's merge). The repo is **private** (seen
2026-12-05); owner rule 2026-12-05: run e2e on GitHub Actions only, making the repo public for the
run and private again right after (check no secret is in the tree first). Open a PR while private
first: if its checks start, the repo stays private. If a PR's checks do not start, tell the owner
rather than falling back to a local Docker run. Do not invent commands that don't exist.

## Where to read what

Read order: this file → `context/project-overview.md` → `context/progress-tracker.md` → the current
position's spec → only the context doc the task needs. **Do not read every doc.** Full document map and
precedence order: `context/project-overview.md` §6. Visual work: `context/ui-tokens.md`,
`ui-rules.md`, and check `ui-registry.md` before creating any component.

## Rules that never bend

Canonical text and reasons: `context/project-overview.md` §4 (it wins if this summary differs).

1. **Never oversell.** `available = allocated − confirmed − active_holds`; hold/confirm/allocation change are atomic DB operations; allocation ≥ confirmed + active holds (except an old trip with unlimited seats, owner 2026-12-11; not offered on standard trips, spec 0031).
2. **Nothing sold is invented.** Server computes price/total/availability from DB and snapshots them; no artificial urgency; no hidden mandatory costs; comparison is factual, never "best".
3. **Private data stays private via RLS + private storage.** Agency contacts and verification documents never public; agencies see only their own data; minimal tourist PII to agencies.
4. **One door per risky system.** Payments → `src/lib/payments/` (adapter); service-role key → `src/lib/supabase/admin.ts`; email → `src/lib/email/`; R2 keys → `src/lib/storage/r2.ts`; AI → `src/lib/ai/`. Lint-enforced.
5. **Booking, payment, refund, settlement are separate records with the brief's state sets only.**
6. **No automatic payouts; commission is config**, never a literal `0`.
7. **Consequential operations are audit-logged** (who, when, old, new) in the same transaction.
8. **Only verified payments confirm.** `CONFIRMED` and `PAID` come only from a signed webhook or a server to server lookup that shows the paid amount, never from the browser's return redirect.
9. **Tourist booking access needs an unguessable token** (HMAC cookie to act, link token to view) or a signed in tourist account with the booking's confirmed email (spec 0012), never a reference alone; the link and the account only view, ask to cancel (an admin confirms; spec 0019), and write, edit, or delete the one review of a completed booking (spec 0022), and the account may start a checkout for an offer on its own custom trip request (spec 0033); failed checks are rate limited.
10. **Secrets never reach the client.** Only publishable values use `NEXT_PUBLIC_`; provider keys are read only inside their door (lint enforced).
11. **Content is rendered escaped**, emails included: agency, admin, and tourist text is never raw HTML.

**Scope rule:** anything not in the brief → ask before building (brief §40).

## How we build (from `docs/engineering-approach.md`)

- **Tracer bullets, strict order.** One position from `context/build-plan.md` at a time: migration →
  RLS → data layer → logic → server action → UI, each layer tested, before the next position starts.
- **Spec first.** No spec for the position → write one (`/architect`) before code. Specs:
  `docs/specs/NNNN-kebab-title.md`, statuses Proposed / In Progress / Accepted / Superseded / Assumed.
- **Tests-first on risky paths** (RLS, inventory functions, pricing, state transitions, payment
  callbacks, audit triggers): list in `context/code-standards.md`.
- **Each position adds its own write path.** Never inherit grants a slice didn't earn.
- **Schema changes only via `supabase/migrations/`.** Never ad-hoc SQL against a shared database.
- **Stop and ask** on rule conflicts, missing decisions, unsourced values (project-overview §5).
- **End of session:** update `progress-tracker.md`; fold new permanent decisions into the right doc.
  Delete or fix any line here the moment it stops being true.

## Claude Code tooling (`.claude/`)

- `settings.json` **denies** Read/Edit/Write on secret env files (`.env`, `.env.local`, `.env.*.local`,
  `.env.sentry-build-plugin`...); `.env.example` stays readable. Asks before `git push`, `vercel env`,
  remote `supabase db push`, `gh repo`.
- `hooks/guard-bash.mjs` (PreToolUse, Bash/PowerShell) blocks shell reads of env files, force push,
  broad recursive deletes, DROP/TRUNCATE, linked-DB reset, direct prod deploys. It scans the whole
  command, so a commit message that *mentions* a blocked phrase is blocked too: write the message to a
  file and use `git commit -F <file>`.
- `hooks/format-on-write.mjs` (PostToolUse, Edit/Write) runs Prettier on edited code files.
- `agents/slice-reviewer.md`: fresh-context check of a position against its spec ACs and every rule in `project-overview.md` §4.
  `agents/security-reviewer.md`: adversarial review (RLS, overselling, payments, PII). Both read-only, Opus.
- `launch.json`: `jawla-dev` preview config.

## Model / effort posture

- Strong model, high effort: schema, RLS, inventory/concurrency, payments, auth, security review.
- Default effort: UI slices built from tokens/rules, CRUD following an existing pattern.
- Fast model: copy tweaks, renames, formatting, doc updates.
- Reviews at gates G1/G2 run in a fresh context that did not write the code (`/check review`).

## Skills

**User-level** (`~/.claude/skills/`; reviewed only for file conventions so far):

| Skill | Use here | Project override |
|---|---|---|
| `/architect` | Write a position's spec | Spec format matches. Read the brief sections listed in build-plan for the position |
| `/develop` | Build a position from its spec | Follow build-plan cadence; there is no `docs/scope/` (see `/scope`) |
| `/check` | `verify` against a spec's ACs; `review` = independent reviewer for gates | Writes `docs/reviews/` |
| `/test` | Write tests for a change | Must honor tests-first list in code-standards |
| `/debug` | Root-cause a failure | — |
| `/sync` | Post-change doc re-sync (approach §8) | — |
| `/document` | PR text, changelog | — |
| `/audit` | **Don't run in bootstrap mode**: AGENTS.md already exists | — |
| `/scope` | **Do not use until Q1 is resolved.** It writes `docs/scope/`, overlapping `context/build-plan.md` (authoritative) | — |
| caveman (plugin) | Terse chat output | Never applied to code, commits, or docs |

**Project skills** (`.claude/skills/`, committed, reviewed line by line):

| Skill | Source | Use here | Project override |
|---|---|---|---|
| `supabase` | [supabase/agent-skills](https://github.com/supabase/agent-skills) @ `551274e` (2026-09-24), MIT, vendored 2026-09-27; markdown only, no scripts | Security checklist for auth/RLS/views/storage; CLI and docs lookup | **Its "iterate with `execute_sql` / `supabase db query`, then `db pull`" workflow is wrong here**: the Supabase connector points at the cloud project, so that would edit production. Schema changes: `npx supabase migration new <name>`, edit the file, `npm run db:reset` locally, pgTAP tests. **Ignore "create `.mcp.json`"**: we use the account connector |
| `supabase-postgres-best-practices` | same repo and commit | Schema, RLS, indexes, locking (holds: `lock-skip-locked`, `lock-short-transactions`) | None |
| `integration-nextjs-app-router/` | Left by the PostHog wizard | None: reference docs only, no `SKILL.md`, never loads | Delete if it causes confusion |
| `resend` | [resend/resend-skills](https://github.com/resend/resend-skills) `skills/resend` @ `47e7098` (2026-10-09), MIT, vendored 2026-10-09; markdown only (`fetch-all-templates.mjs` left out) | Resend REST API facts: send, idempotency keys, errors, domains (position 05 email door) | **Never install the Resend SDK** ("always install the latest SDK" does not apply): spec 0004 calls the REST API with `fetch` from `src/lib/email/` only, `Idempotency-Key` = `<booking id>:<kind>`. Receiving, broadcasts, contacts, automations are out of scope |
| `turnstile/references/nextjs-app.md` | [cloudflare/skills](https://github.com/cloudflare/skills) `skills/turnstile-spin` @ `a18ffe2` (2026-10-08), Apache 2.0, vendored 2026-10-09; one reference file | Explicit render, token reset, siteverify checks (success, action, hostname) | Reference only, no `SKILL.md`, never loads. Its wizard (`SKILL.md` + `scripts/`) was left out: it creates widgets and handles secrets, which are owner steps (S10). Our env names are `TURNSTILE_SECRET_KEY` and `NEXT_PUBLIC_TURNSTILE_SITE_KEY`; hostnames come from `appOrigin()` (spec 0004) |
| `schema`, `seo-audit`, `ai-seo`, `content-strategy` | [coreyhaines31/marketingskills](https://github.com/coreyhaines31/marketingskills) `skills/<name>/SKILL.md` @ `7f27586` (2026-12-05), MIT (`.claude/skills/MARKETINGSKILLS-LICENSE`), vendored 2026-12-06 (spec 0018, owner decision 1); only the four `SKILL.md` files, reviewed line by line, no `references/` or `evals/`, no `npx skills add` | Structured data (JSON-LD) rules, technical and multilingual SEO audits, AI search, content and keyword planning (position 15) | **Rule 2 wins:** `aggregateRating` only on trip pages with an offer, from published reviews (spec 0022), never `review` nodes or agency ratings; no FAQ or HowTo markup for Google; content never calls a listed agency or trip "best", never invents statistics, quotes, or customer claims. **Rule 3:** `contactPoint` only for Leal itself, never an agency. Routing stays `as-needed` (English unprefixed, `/ar`), not "all locales prefixed". No `/blog`, `llms.txt`, `/pricing.md`, `/okf/`, Merchant Center, or new URL structures without the owner (brief §40); destination guides live on `/destinations/<slug>`. Never run their tools (`npx is-agentic`, Firecrawl, SEOmator, Magister, Omnia, paid monitors) or add an MCP server: keyword data is DataForSEO, owner's account, user scope. There is no `product-marketing.md`; read `AGENTS.md`, the spec, and `docs/seo-plan.md`. Linked `references/*.md` files are not vendored: say so rather than guess |

To update a vendored skill: re-review the diff between the pinned commit and the new one, then bump the commit here.

**Declined:**
- `posthog/posthog-for-claude` `posthog-instrumentation` (2026-10-09, spec 0004 task 7 review): 70 generic lines, and its example `posthog.identify(userId, { email })` breaks rule 3. Our events go through `src/lib/observability/analytics.ts` (and the server helper at 05) with no personal data.
- `@exchangerateapi/mcp-server` MCP (2026-10-12, spec 0005): its listing asks for a key from `exchange-rateapi.com`, not the rates provider's own `exchangerate-api.com`, so its publisher is unconfirmed; the app fetches the feed itself, so there is nothing to connect.
- `mvanhorn/printing-press-library` skill `pp-exchangerate-api` (2026-10-12, spec 0005, offered and not installed): the owner asked to install it, the assistant did not run the installer because it downloads and runs binaries (skills.sh audit MEDIUM). If the owner installs it, review its `SKILL.md` line by line and add it to the project skills table above.
- `vercel/vercel-plugin` (2026-09-27): adds 3 SessionStart hooks (one injects its own CLAUDE.md content), a PostToolUse **telemetry** hook on every Skill call, plus 3 agents and 4 commands. That's heavy context and data sent out, for a project that only uses Vercel for hosting and env (the CLI covers that).

## MCP servers (account-level connectors, not project config)

| Server | Use here | Gate |
|---|---|---|
| Supabase | Docs search, advisors, logs, reading project state. Use only the Jawla org's projects; org "Moaz" projects (quraan, careery) belong to other work | Write tools (`create_project`, `apply_migration`, `execute_sql`, `deploy_edge_function`, branches, anything with cost) **only when the owner asks in chat**. Schema changes go through migration files, never `execute_sql` |
| Vercel | Hosting: deploy status, build/runtime logs | Project creation, deploys, env changes, domains, purchases only when the owner asks |
| PostHog | Analytics events (brief §38), session replay, server logs; US-cloud project 631004 ("Default project"), session connector `posthog-leal` (user scope in this config dir, never in committed files); client IPs discarded | Writes only when the owner asks |
| Sentry | Error monitoring, EU org `jawla-i1`, project `jawla` (existing orgs `careery-ww`, `moaz-gu` belong to other projects; don't use them) | Writes only when the owner asks |

Other connected servers (Shopify, Tally, Typeform, Drive, docs) are unrelated to this project; don't use
them here. `codegraph` failed to connect at bootstrap.

## Git

- Remote: GitHub `Moaz-Allam/Jawla` (**private** as of 2026-12-05, made public only for CI runs, see Commands; never commit secrets or real data), default branch `main`. Vercel deploys `main` to production and every PR to a preview. The Supabase GitHub integration applies new migrations to the cloud project when a PR merges to `main` (found 2026-11-30): a migration goes live with its merge, so the owner's cloud prerequisites come first.
- One position = one branch and one PR. Conventional Commits.
- Commit or push only when the owner asks. Never force-push shared branches.
- Never commit `.env*` (except `.env.example`).

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
