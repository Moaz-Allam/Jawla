# Architecture

*v2, 2026-09-26, rewritten from the pilot brief. Sections marked TBD fill in as positions land; each
position's spec updates the relevant section in the same change. Exact versions live in `AGENTS.md`.*

## System shape

One Next.js App Router application (server components, server actions, route handlers) on Supabase
(Postgres, Auth, RLS, Storage). Three surfaces in one app:

| Surface | Who | Auth |
|---|---|---|
| Public site (`/`, `/trips/...`, `/agencies/...`, `/destinations/...`, `/compare`, checkout, booking pages) | Tourists | None; booking identity at checkout |
| Agency portal | Agency users | Supabase Auth login, agency role |
| Admin panel | Internal team | Supabase Auth login, admin role |

Local development runs Supabase in Docker via the Supabase CLI. Hosting: Vercel (production from `main`,
preview per PR) + one Supabase cloud project, which is production; previews use it too (no staging,
owner 2026-12-06). Timezone for departures: `Africa/Cairo` unless a spec says otherwise
(Q16).

**Locales:** next-intl, English default at unprefixed paths, Arabic at `/ar/...` with `dir="rtl"`. UI
strings in `messages/{en,ar}.json`. Money/dates formatted with `Intl` per locale. Trip/agency content
is stored in English only (Q20, owner 2026-10-07); Arabic pages show it as is. Only `agencies.name_ar`
(spec 0002, optional) is bilingual.

## Trust boundaries

| Boundary | Trusted? | Rule |
|---|---|---|
| Browser | No | Re-validated server-side (Zod). Price, totals, availability from client ignored (rule 2) |
| Server actions / route handlers | Partially | Use the user-scoped Supabase client; RLS still applies |
| Postgres + RLS + DB functions | Yes: the enforcement layer | Rules 1, 3, 5, 7 live here and are proven by pgTAP |
| Service-role client (`src/lib/supabase/admin.ts`) | Bypasses RLS | Server-only; only where a spec justifies it: checkout actions, payment webhooks, the recheck route, the status route, the booking page (spec 0004), plus the staff auth cases of spec 0002. Writes to booking, payment, and refund tables only through `api.*` functions |
| Payment provider callbacks | No until verified | `XPay-Signature` (HMAC-SHA256 over `<t>.<raw body>`, 5 minutes, mode must match) verified before parsing; idempotent by event id and by state; or a server lookup with our secret key |
| Media storage (Cloudflare R2, spec 0027) | No | Public bucket `leal-media`: trip, agency, destination, and hero media. Uploads only through URLs the server signs for a key the database reserved; the database decides every delete |
| Supabase Storage | Per bucket | Private bucket `verification`: verification documents, admin-only. The old public `media` bucket is emptied after the R2 move |
| Agency/admin-entered content | No | Rendered escaped |

## Single doors (rule 4)

| System | Module | Status |
|---|---|---|
| Payment provider (EGP) | `src/lib/payments/` (adapter interface + XPay impl; fake provider for tests) | **XPay** (owner 2026-10-09; test mode first, Individual track live); Paymob possible later behind the same adapter |
| Supabase service role | `src/lib/supabase/admin.ts` | Position 00 |
| Email provider | `src/lib/email/` | Resend REST API through `fetch` (no SDK) with `Idempotency-Key`; `outbox` mode (JSON files under `.outbox/`) on local machines and CI only (spec 0004 slice 05) |
| Media storage (Cloudflare R2) | `src/lib/storage/r2.ts` (server-only: the token's keys, SigV4 signing, HEAD, DELETE) and `src/lib/storage/r2-location.ts` (account, bucket, local endpoint; read by `next.config.ts` for the CSP) | Spec 0027. Lint allows `R2_ACCESS_KEY_ID`/`R2_SECRET_ACCESS_KEY` only in `r2.ts` and the location names only in `r2-location.ts`; the scripts' own signer (`scripts/lib/r2.mjs`) is the one documented exception |
| AI model (Cloudflare Workers AI) | `src/lib/ai/` (server-only: `askForJson`, `aiReady`) | Spec 0038. `fetch` only; a fake on local machines and CI, refused on deployments. It never logs a prompt or a reply |

**Other services:** Sentry (errors, EU), PostHog (US cloud; analytics events + masked session replay via `posthog-js` through a `/ingest` proxy; server logs via OpenTelemetry from `instrumentation.ts`), Cloudflare
Turnstile (bot check on start-checkout), uptime monitor.

## Core domain (from brief; exact schema decided per position spec)

Entities named by the brief: **agency** (+ verification record, configurable fields), **trip**
(itinerary, inclusions, exclusions, mandatory vs optional extra costs, pickup area/instructions, media),
**departure** (datetime, allocated seats, status), **hold**, **booking** (lead traveler, additional
travelers: name + adult/child), **payment**, **refund**, **settlement**, **audit log**, **internal
booking note**, **platform config** (commission rate, brand).

**Inventory formula (rule 1):** `available = allocated − confirmed − active_holds`, where an active
hold is unexpired and not converted. Hold TTL: 10 minutes.

**State machines (rule 5)** — transitions are decided per position spec:

- Booking: `CHECKOUT_HOLD → PAYMENT_PENDING → CONFIRMED → COMPLETED`; cancellations to
  `CUSTOMER_CANCELLED | AGENCY_CANCELLED | ADMIN_CANCELLED`
- Payment: `CREATED → PENDING → PAID | FAILED`; `PAID → REFUND_PENDING → REFUNDED`
- Settlement: `NOT_ELIGIBLE → ELIGIBLE (24h before departure) → PROCESSING → SETTLED`; `HELD`

**Money:** EGP only, integer piasters. Booking snapshots unit price, traveler count, total, currency,
commission rate at time of booking.

## Subsystems needing care

- **Holds and concurrency** (rule 1): decided at 04, see "Checkout, payment, and booking" below
  (lazy expiry, seats counted under the departure lock).
- **Hold abuse**: Turnstile plus two limits per address (5 attempts in 10 minutes, 2 active holds),
  limiter in Postgres (Q23). See below.
- **Hold expiry vs late payment** (Q13): decided at 05, see below.
- **Payment adapter**: XPay behind `src/lib/payments/` (05); no manual fallback (Q5).
- **Tourist booking access**: two HMAC tokens, see below (Q7: secret link only until 10).
- **Media pipeline**: decided at 02 (spec 0003, Q11 resolved); see "Trips and media" below.
- **Audit logging** (rule 7): pattern set at 01, applied by every later position (see below).

## Staff auth and roles (position 01, spec 0002)

- **Who is staff:** `public.staff_members` (one row per login: `role` admin|agency, `agency_id`, access
  state, `must_change_password`). Tourists sign in only to My bookings (spec 0012, Tourist accounts
  below) and never have a staff row. Public sign up is off; staff logins are created only by admins
  (admin API) or `npm run admin:create`. **Staff need a password sign in** (spec 0012 AC-17):
  `private.current_login()` (so `current_staff()`, `is_admin()`, `my_agency_id()`, `my_user_id()`,
  and `my_login_id()`) returns nothing unless the JWT's `amr` lists `password`, and the app's
  `getStaffSession` does the same from `getClaims()`; an emailed code session for a staff email gets
  no staff data. **Every pgTAP test acting as staff claims `"amr":[{"method":"password",...}]`.**
- **Authorization lives in the database.** Private schema helpers, `security definer` with an empty
  `search_path`, callable by `authenticated` only: `private.current_staff()` (the caller's row, only
  while the user and their agency are active **and the "must change password" mark is cleared**),
  `is_admin()`, `my_agency_id()`, `my_user_id()`. Every policy is `to authenticated` and wraps
  helpers in `(select ...)`. Later positions write policies like
  `using ((select private.is_admin()) or agency_id = (select private.my_agency_id()))`, so a user
  still on a temporary password gets nothing. The one exception is `staff_members` select, which
  uses `private.my_login_id()` (from `current_login()`, active but mark ignored) so the user can
  read their own row and reach the password page. Never read `user_metadata` or JWT claims for
  authorization, with one exception: the `aal` claim (below), which Supabase Auth signs itself.
  **Revoke PUBLIC execute on every new function explicitly** (`revoke all on function
  ... from public, anon, authenticated, service_role`): the 0002 follow-up's per schema default
  privilege cannot remove PUBLIC's global default (found at 02; pgTAP `010` catches a miss).
- **Disabling is immediate:** the helpers stop returning a disabled user/agency on the next query,
  and `syncAccessBans` (`src/lib/auth/access-sync.ts`) then bans the auth user (`876000h`) so sign
  in and refresh fail. The ban always mirrors effective access = user active AND (admin OR agency
  active); re running a disable/enable only re syncs.
- **Guard triggers** hold invariants against direct API calls: fixed columns (role, agency, email,
  slug), one login per agency, only display name and phone for non admins, no self disable, at
  least one active admin (advisory lock `hashtextextended('public.staff_members:last_admin', 0)`),
  no enabling a user of a disabled agency, only the service role clears `must_change_password`.
  Expected refusals raise SQLSTATE `P0001` with the code as the message; `src/lib/db/errors.ts` maps
  them.
- **Audit pattern (reuse it):** `private.audit_row_change('<entity>', '<col>,<col>' [, '<id col>'])`
  as an `after insert or update or delete ... for each row` trigger. One entry per change, same
  transaction; only listed columns are copied (never PII); actor = `auth.uid()` + their staff role,
  or `system` with no user (secret key scripts). `audit_log` is select only for admins; update,
  delete, and truncate raise for everyone.
- **Secret key use** (rule 4, via `src/lib/supabase/admin.ts`): creating/deleting auth users,
  setting passwords, bans, clearing the password mark. Admin writes otherwise use the admin's own
  session so the audit names them. Plain Node scripts (`db:seed`, `admin:create`, `test:e2e`) are
  documented lint exceptions.
- **Routes:** `src/app/[locale]/(staff)/` (login, login/forgot, login/reset, staff router, access
  disabled, account/password, account/two-step, account/recovery-codes, portal, admin). Admin is
  English only: `proxy.ts` redirects `/ar/admin/*` → `/admin/*` and never auto detects Arabic on
  `/admin` or `/account/two-step`; the two step page sends an admin on `/ar` to English and keeps an
  agency's language (spec 0023). Staff pages are `noindex` and never session recorded.
- **Staff sign in security (spec 0023):** sign in runs in a server action
  (`src/lib/auth/sign-in-actions.ts`) behind Turnstile (`staff_sign_in`), limited per address
  (`ssign:ip:`) and locked per email and address after `platform.staffSignIn.failuresPerEmail`
  wrong passwords in the window (`ssign:fail:<email HMAC>:<address HMAC>`), and per email
  everywhere after `failuresAllAddresses` (`ssign:failall:<email HMAC>`); a password reset clears
  both (`api.clear_staff_sign_in_lock`), and so does a temporary password from Admin → Staff
  (`issueTemporaryPassword`); a known device (`api.is_known_staff_device`) is held only
  by its own address's lock. The lock emails the staff login itself, at most once a day. Every
  staff email goes through `src/lib/auth/staff-mail.ts`, capped across all staff where Resend sends
  (`platform.staffEmails`: notices `smail:notice:*`, admins' notices `smail:admin:*` so others can
  never drop an admin's warning, reset links `smail:reset:*`; with the tourist sign in cap at most
  70 a day, so 30 stay for booking emails); recording a device or spending a recovery code needs a
  live session (`private.has_live_session()`, migration `staff_sign_in_hardening`), and a recovery
  code works only at `aal1`; password, two step, and recovery
  code changes send a "security setting changed" email. The new password form has its own
  Turnstile action (`staff_password_set`). Supabase's
  own Auth endpoint is still reachable directly and is not counted; the authenticator protects
  admins. "Forgot password?" (`reset-actions.ts`): Turnstile, limits per
  address and per email, a fixed answer time, and the link (`/login/reset#token=`, Supabase
  `generateLink` recovery) sent in `after()` only to a staff account with access; the reset checks
  the token on a stateless client, sets the password with the secret key, then
  `api.record_password_reset` (service role) clears the mark, ends every session, and audits. It
  never signs the browser in, so the authenticator still follows. Two step sign in is optional for
  agencies: `current_staff()` needs `aal2` once a login has a verified factor (any role), and
  `private.two_step_staff()` gates the security functions (`api.create_recovery_codes`,
  `recovery_codes_left`, `turn_off_two_step` agency only, and `record_two_step_enrolled`). Recovery
  codes: 10, sha256 of `user id:code` in `private.staff_recovery_codes`, shown once;
  `api.use_recovery_code` (at aal1, 5 tries per 15 minutes) removes the factors, the codes, and
  every other session (admins then set up again). `api.note_staff_device` keeps 20 device ids per
  login (cookie `leal_staff_device`, `__Host-` on deployments) and the action emails a new device
  sign in after the first. `api.end_my_other_sessions` ends every session but the caller's; an
  agency's other access tokens stay valid until they expire (up to an hour), admin ones fail at
  once (`is_admin` checks the session row). Audit actions: `staff.recovery_codes_created`,
  `staff.recovery_code_used`, `staff.two_step_disabled`, `staff.other_sessions_ended`,
  `staff.password_reset`.
- **Admin two step login (gate G2, spec 0011):** admins sign in with a password, then a 6 digit code
  from an authenticator app (Supabase Auth TOTP; factors live in Supabase's `auth.mfa_factors`, no
  table of ours). `private.is_admin()` also requires `coalesce(auth.jwt() ->> 'aal', 'aal1') =
  'aal2'`, a live `aal2` row for the token's `session_id` in `auth.sessions` (so a reset or sign out
  cuts admin rights on the next request), and at most one verified factor, so every admin policy,
  storage policy, and `api` function refuses a password only admin session; the trigger
  `staff_members_two_step_guard` also stops an `aal1` admin with an authenticator editing their own
  row; agency checks are unchanged, and `caller_kind()` still returns `system` first for secret
  key and cron calls. **Every pgTAP test acting as an admin claims `"aal":"aal2"` plus a
  `session_id` whose `auth.sessions` row (inserted by the test) is at `aal2`.** The app session
  (`getStaffSession`) carries `aal` (from `getClaims()`) and, for admins, `hasVerifiedFactor` (from
  `auth.mfa.listFactors()` with the user's session, on every admin request; a refused lookup means
  the session was ended, so it counts as signed out). Routing: an admin at `aal1` reaches only
  `/account/two-step` and, while they have no authenticator yet, `/account/password`; an admin who
  has one enters the code before a password change. Server actions return `two_step_required` before
  any work (own password and profile are allowed at `aal1` only with no authenticator). Setup is
  browser side (unenroll pending, enroll, challenge and verify); once `aal2`, the session keeps it for
  its life. Audit: `api.record_two_step_enrolled()` (idempotent per factor, called by the setup page
  and by the admin layout on each load: the verify runs inside Supabase Auth, so it cannot share its
  transaction, a documented exception to rule 7). Owner recovery: `npm run admin:reset-two-step`
  (deletes factors, `api.end_user_sessions`, then `api.record_two_step_reset`, both service role
  only). Local: `config.toml` turns TOTP on with a cap of 2 factors; `db:seed` gives the local admin a
  fixed public test key (`SEED.admin.totpKey`); e2e computes codes with `e2e/support/totp.ts`.
  Supabase accepts the same code again within its 30 second step, limits verification per IP, ends
  a user's other `aal1` sessions when one passes the code, and fails one of two simultaneous
  verifies of a factor (e2e sign ins of the seeded admin take turns for that reason).

## Trips and media (position 02, spec 0003)

- **Tables:** `destinations` (public, admin adds/renames, never deleted), `trips` (one agency forever,
  slug fixed after first publish, `draft → published ⇄ unpublished`, prices in piasters, itinerary and
  extra costs as jsonb arrays checked by Zod on every write), `trip_media` (photos and videos, only
  `position` and `caption` change after upload), `agency_contacts` (private, 02b UI), plus public
  profile columns on `agencies`. One migration for all of position 02: `*_trips_catalog.sql`.
- **Visibility = `status = 'published'` AND agency active**, enforced by anon RLS policies (trips read
  agencies, media read trips, each under anon's own RLS) and **column grants** (anon never gets
  `created_by`, contacts, or `disabled_reason`; `select *` fails for anon by design). New tables start
  with `revoke all ... from anon, authenticated, service_role`, then grant exactly what the spec lists.
  The secret key has no rights on these tables (no slice needed it).
- **Public reads** go through `src/lib/supabase/public.ts` (`createPublicClient`): publishable key, no
  session, so a signed in admin sees exactly what an anonymous visitor sees. Public loaders name every
  column (`src/lib/trips/queries.ts`); the admin preview passes its own session to the same loader.
- **Guards** (`private.guard_trips`, `guard_trip_media`, `guard_destinations`, `guard_agency_contacts`,
  extended `guard_agencies`) hold the publish checks (required fields, at least one photo, agency
  active), the slug lock, pinned publish times, the transition list, the media limits (15 photos,
  3 videos per trip, read from `private.media_limit()` since migration `media_limits`, owner 2026-12-12), and "a published trip keeps a photo". Media inserts and deletes lock the parent trip row
  (`for update`), which serializes uploads with each other and with publishing (pgTAP `023` races two
  sessions).
- **Guards read the media ledger** `private.media_objects` (spec 0027; before it, Storage's own
  `storage.objects`) to accept a media row only when its file is in that folder, **confirmed** in
  storage, with the right type and size. They are `security definer` owned by `postgres`, so they
  work for any session. pgTAP `021` and `177` cover them.
- **Media pipeline (spec 0027: Cloudflare R2):** one public bucket `leal-media` served at
  `NEXT_PUBLIC_MEDIA_BASE_URL` (25 MiB, JPEG/PNG/WebP/MP4 only; anyone fetches by URL; paths are
  random uuids, never reused). The browser shrinks photos to 2400px JPEG (drops location data) and
  reads MP4s (60 s max, poster frame) before upload; `prepareMediaUpload` reserves the key in the
  caller's session (`api.reserve_media_upload`: folder, type and size per kind, name, an agency's 4
  unused files) and returns a PUT signed for that exact type and size (`src/lib/storage/r2.ts`) → the
  browser PUTs to R2 → `addTripMedia` HEADs the file and confirms it in the ledger (service role),
  then inserts (the guard checks the confirmed row; on refusal the action hands the files back).
  Deletes remove the row first (audited), then the database releases only files nothing uses
  (`api.release_media_files`), which the server deletes in R2. Locally, in CI, and in e2e, local
  Supabase Storage's S3 endpoint stands in for R2 (`db:env`, `scripts/e2e.mjs`). Next.js resizes
  photos for each screen (`images.remotePatterns` limited to the media address, 31 day cache,
  `dangerouslyAllowLocalIP` only for a local address). Videos load nothing until played. Files carry
  a one year immutable cache header and Next.js resized copies live 31 days, so a deleted file is not
  removed from caches at once. Admins upload only into `trips/<uuid>/` or
  `agencies/<uuid>/` and can't replace a stored file (the guards check type and size at
  registration only). Videos are stored as uploaded, so an MP4's own metadata (for example where
  it was filmed) stays in the public file; ask admins to export clean H.264 files.
- **Audit:** `audit_row_change` gained one generic rule: a change to an audited `status` column is
  recorded as `<entity>.<lower(new status)>` (`trip.published`, `trip.unpublished`), inherited by
  bookings and payments later. Contacts are audited by `updated_at` only (never values). The audit page
  names each subject (trip title, parent trip title for media, destination, agency for contacts; a
  deleted draft's title comes from its own entries) and shows piasters as EGP.
- **Optional activities and notes (spec 0025, migration `optional_activities_and_notes`):** an itinerary step may hold `optional: true` and then `amount_piasters` (whole EGP, price per person paid to the agency on the day; `trips_itinerary_optional`); nothing that prices, holds, or totals a booking reads it. `trips.notes` (up to 5, 1 to 200 characters, `trips_notes_items` via `private.text_items_fit`) is under the contact rule and read by anon; the trip page shows it in a "Good to know" box.
- **Transport, meeting point, audience (owner 2026-12-21, migration `trip_transport_and_audience`):** `trips.departure_location`, `transport_to_destination`, `transport_at_destination` (under the contact rule like the other trip text), `meeting_point_map_url` (a check allows Google Maps addresses only: `google.com/maps`, `google.com.eg/maps`, `maps.google.com`, `maps.app.goo.gl`, `goo.gl/maps`; mirrored by `isMapUrl` in `src/lib/trips/audience.ts`), `audience` (subset of adults, families, solo, couples, groups) and `min_age` (1 to 99). `childrenAllowed(min_age, child_max_age)` hides the children stepper and `startCheckout` refuses children (`children_not_allowed`) before the hold. The picker's date and travelers are kept per trip in sessionStorage (`src/lib/departures/picker-memory.ts`) so a language switch keeps them.
- **Public trip page** `/[locale]/trips/[slug]` is cached (since 2026-12-17, see Caching and CPU)
  and rebuilt at once by staff changes, so an unpublish is a 404 at once; unknown, draft, unpublished, and hidden trips all render the same
  localized 404. Metadata: title, description = summary, canonical, `en`/`ar`/`x-default`
  alternates, Open Graph image = cover at 1200px; `metadataBase` from `VERCEL_PROJECT_PRODUCTION_URL`
  (`src/lib/site.ts`). Trip pages are indexable; staff pages stay `noindex`.

## Standard trips (spec 0031)

- **A trip is answers, not text.** `trips.standard` marks a trip made or published with the form. `trip_drafts`
  holds the answers being written (own agency and admins; saved after each answer); `trips.answers` and
  `trips.page` (`{"en": …, "ar": …}`) hold what is live. Questions, follow ups, and clashes live in
  `src/lib/trips/standard/questions.ts`; the sentences in `compose.ts` with `messages/trip-form.{en,ar}.json`;
  the older columns every other page reads in `derive.ts`.
- **One write path:** `publishForm` (`publish.ts`) checks the answers against the lists, writes the page, and
  calls `api.apply_trip_form` (service role only). Triggers beside the existing guards
  (`private.guard_standard_trips`, `guard_trip_photo_check`, `guard_departure_group`) keep an agency login from
  writing any content column, publishing an unfinished form, or offering more seats than `trips.group_max`. The
  function names the person for the audit log through the `leal.audit_actor` setting, which never replaces a
  real session.
- **Photos** have a box (`trip_media.slot`) and a review (`pending`, `approved`, `rejected` with a reason). Anon
  reads only media with `on_page` (kept by triggers: approved, and part of the page as it is live). An approval
  keeps what it was for in `approved_for` (`private.trip_photo_subject`, mirrored by `photoSubject` in `photos.ts`):
  the photo fills its box only while the plan still has all of that. An agency's upload waits for Admin →
  Photo check; an admin's passes at once. `publishIfReady` runs after each approval: a sent trip goes live with
  its last needed photo, or `trip_drafts.held_back` says why not. Unpublishing or hiding a trip takes it out of
  that line. Media from before the spec counts as approved.
- **Times** (`times.ts`) are one calculation for the form, the clashes, and the page's clock: the drive, each stop's
  `travel` from the one before, and `minutes`. A sunset or sunrise activity is checked against that clock.
- **A fee's Arabic name** is not in the booking's snapshot: `fees()` in `src/lib/bookings/queries.ts` takes
  `label_ar` from the trip's `extra_costs` by the English label, and nothing else (rule 2: never its price).
- **Lists:** `trip_options` (places per destination, activities, meeting points; English and Arabic; admin
  writes, switched off rather than deleted) and `trip_option_requests` ("Not in the list?", at most 20 open per
  agency). A changed list text reaches a live page only when its trip is published again.
- **Old trips** (`standard = false`) are untouched and keep the old editor for admins; an agency's next edit
  opens the form, prefilled by `load.ts`. Unlimited seats stay possible only on them.
- **Readers of `trips.page`:** the trip page (`StandardSections`), comparison (group size row), the booking page,
  and the confirmation email (what to bring).

## Trip helper (spec 0038)

- **A chat beside the nine steps.** `TripChat` is a view of `FormFrame` that only `TripForm` gives it, on a trip that
  was never published, while `TRIP_HELPER` lets this login see it. Its state lives in the page; its answers go
  through the form's own `set`, so both ways write one draft. Offers (spec 0033) have no helper.
- **The AI reads, the code decides.** `readTripText` checks the login, the trip, the length, and the day's limits
  (`platform.tripHelperLimit`), takes contacts out of the text, and asks the door twice at once (short answers; the plan).
  `clean.ts` keeps an answer only when its code is in the form's lists, its quoted words are in the text, and those words
  can mean it (`means.ts`, a word list for each code: a new code in `lists.ts` needs its words there). The action saves nothing, and logs counts only.
- **It fills in at once** (owner, 2026-12-31). `fill` in `merge.ts` puts in what only adds. What would change a given
  answer is asked with both shown. Nothing is approved one by one: the agency checks the trip on the check page.
- **The form asks.** `next.ts` takes the next question from `openQuestions` and `shownClashes`, never from the AI, so
  the chat works the same when the AI is off, slow, or used up. `gaps.ts` asks what a plan lacks one thing at a time, and
  `typed.ts` reads short typed answers without the AI.

## Departures and live seats (position 03, spec 0004 slice 03)

- **Table:** `departures` (trip, `departs_at` instant, `allocated_seats` 0 to 500, `scheduled` → `cancelled` final). Never deleted, except with a never published draft trip (cascade). Admins write through RLS and `private.guard_departures`: future times only, no duplicate time per trip among scheduled ones, date or time change and cancel only with zero confirmed and zero held seats, seats never below confirmed + held (`allocation_below_floor`, rule 1), nothing changes once departed. Trips gain an optional child price and child age (set together, child price ≤ adult price).
- **Seats are never stored.** `private.departure_seat_counts(departure)` returns allocated, confirmed, held, available; slice 03 ships it with zero bookings, slice 04 replaces it with the real count from bookings. Seat changes are UPDATEs that hold the departure's row lock; hold creation (04) takes the same lock.
- **Cairo time (Q16).** Admins enter a Cairo date and time; `private.cairo_instant` turns them into an instant in Postgres and refuses local times a daylight saving change skips or repeats (`invalid_local_time`). Every page formats departures with `timeZone: "Africa/Cairo"` (`src/lib/departures/time.ts`) and labels them "Egypt time".
- **The `api` schema** (owner decision 2026-10-09): security definer functions that the API may call live in a separate exposed schema `api`, so `public` keeps no definer function (pgTAP 010) and `private` stays unexposed. `api` holds functions only; pgTAP `005` lists every `api` function with exactly the roles that may execute it. Server code calls them with `supabase.schema("api").rpc(...)`. Every Supabase project must expose `api` (local `config.toml`, the cloud dashboard's API settings, `jawla-staging` at G3); `npm run db:types` generates both schemas.
- **Reads:** `api.trip_departures(trip, cutoff)` (anon): scheduled departures of a visible trip after now + the 24 hour sales cutoff, with available seats only. `api.admin_trip_departures(trip)` (admins, else no rows): every departure with all counts and a `departed` flag from the database clock. Admin writes go through `public.create_departures` (several dates, all or nothing) and `public.update_departure`, both security invoker so RLS and the guard apply.
- **Refusal details:** guards put JSON in the error detail when the message needs a value (`{"date": ...}`, `{"floor": n}`); `dbError()` in `src/lib/db/errors.ts` returns the code and that detail.
- **Public page:** the Dates section (`DeparturePicker`) starts from the dates the page carries (the trip page is cached up to an hour since 2026-12-17) and fetches `GET /api/trips/<id>/departures` (no store) once on open, then again on select, traveler change, and tab focus, so a date that sold out since says so. Totals there are display only; the hold (04) recomputes everything in the database.
- **Audit:** `departure.created`, `departure.updated` (time or seats, the brief's "inventory changed"), `departure.cancelled`; the audit page names a departure by its trip title and Cairo time.
- **A price per date (spec 0024, migration `date_prices`):** `departures.adult_price_piasters` and `child_price_piasters` (whole EGP, optional; a child price only on a trip with one). `private.date_prices(trip, departure)` is the one rule: the date's own adult price, else the trip's; children pay the adult price on a trip without a child price, else the date's child price, else the trip's. `checkout_create_hold` snapshots those prices and `guard_bookings` refuses any other (`invalid_snapshot`). Child ≤ adult holds for every scheduled date not yet left, checked from the date side (`guard_departures`) and the trip side (`private.check_trip_date_prices`, an AFTER trigger on the trip's prices and child age), both `date_price_conflict {date}`, each reading the other's row FOR SHARE. Prices change with holds and bookings (they keep theirs) and are audited in `departure.updated`. Reads: `api.trip_departures` returns each date's selling prices, `api.admin_trip_departures` the date's own, `api.trip_price_ranges` (anon) the lowest and highest adult price of each visible trip's open dates (with a free seat). `src/lib/departures/prices.ts` mirrors the rule for display (`sellingPrices`) and picks the "From" price (`openPriceRange`, `shownPrice`, `pricedAsCheapestDate`) for cards, filter and sort, the trip page, Compare, and the `AggregateOffer`.

## Checkout, payment, and booking (positions 04 and 05, spec 0004 slices 04 and 05)

- **Holds are bookings.** A hold is a `bookings` row in `CHECKOUT_HOLD` with `hold_expires_at` (10 minutes, `platform.holdTtlMinutes`). Expiry is lazy: a hold past its time simply stops counting, with no job, and is never stored as a state (screens label it "Expired"). Seats are counted from booking rows inside `private.departure_seat_counts` (confirmed = `CONFIRMED` + `COMPLETED`; held = `CHECKOUT_HOLD` + `PAYMENT_PENDING` with an unexpired hold). Every write that can break rule 1 (hold, confirm, late confirm, seat change) locks the departure row and checks in the same transaction.
- **Tourists never touch the database.** Checkout actions prove what they must first (Turnstile and the address limits for a new hold; the `leal_ck_<reference>` cookie for anything on an existing booking), then call one `api.checkout_*` function with the secret key. Every booking, payment, and refund write goes through an `api.*` function (service role only); RLS gives admins read only access; agencies get theirs at 07.
- **Snapshots (rule 2).** `checkout_create_hold` copies prices, total, commission, departure time, mandatory on site fees, and free cancellation hours onto the booking; checkout, booking page, and emails read only the snapshot. Trip content (itinerary, pickup) is read live.
- **Lock order, every function:** booking → payment → departure, and booking → payment → refund. A function starting from a payment or a session reads the booking id without a lock, then locks in that order, so the webhook, the recheck, and checkout never deadlock.
- **Payment seam** (`src/lib/payments/`, rule 4): `createCheckout`, `expireCheckout`, `getCheckout`, `refund`, `getRefund`, `listRefunds`, `verifyCallback`. XPay adapter: `fetch` to `https://api.xpay.app`, Bearer secret key, `Idempotency-Key` on creates (payment id for sessions, refund id for refunds), 10 second timeout, one retry for reads and keyed creates; cards and ValU only; 30 minute sessions; captured amount from the payment intent's `amountReceived`, else the session total; refunds listed by the session's latest charge. The fake provider speaks the same JSON and signs the same way with a public secret, serves a local hosted page (`/api/payments/fake/<session>`), and is refused on deployments. Only the payments door reads `XPAY_*` (lint rule).
- **Payment flow** (`src/lib/bookings/payment-flow.ts`): Pay saves details and starts one payment (`checkout_start_payment`: one hold extension, 3 minute minimum window afterwards, 3 attempts that reached XPay, one open payment), creates the session, stores its URL, and redirects. Before a new attempt or a cancel, an open payment is settled: expire the session, look it up, apply the answer. Every verified result goes through `api.apply_payment_result` (confirm, fail, or refund for exactly what was captured: late with seats gone, departure cancelled, left, or moved, amount mismatch, duplicate payment). Work after the commit (refund request, emails, server analytics) never undoes the database; failures alert and are retried.
- **Webhooks:** `/api/webhooks/xpay` (and `/api/webhooks/fake` locally): raw body verified first; 400 on a bad signature, stale time, or wrong mode; 200 once the database committed (outside work runs in `after()`); 500 when no payment matches or the database fails, so XPay delivers again (it retries: 5 times in test mode, 13 over 3 days live).
- **Two scheduled jobs (pg_cron):** the daily purge of abandoned checkout details (7 days, skips money in motion) and `private.reconcile_tick()` hourly at minute 7 (every 10 minutes until 2026-12-17), which posts `/api/cron/reconcile-payments` through `pg_net` with `CRON_SECRET` when the Vault entries `reconcile_url` and `reconcile_secret` exist (cloud only) and `private.recheck_has_work()` finds something the route would act on (the same reads, in SQL). The signed webhook is the primary path; the recheck is its backup. The recheck asks XPay about stale pending payments and payments we failed ourselves (reasons `provider_error`, `replaced`, `cancelled`, 48 hours back), completes or alerts on refunds (always listing XPay's refunds first, then same key retries only within XPay's 24 hours from `requested_at`, else `created_at`), sends emails still due, and emails ops a summary when it changed anything.
- **Tourist access (Q2 rules approved 2026-10-09, hardened at G1 2026-10-11):** three 256 bit HMACs with `APP_HMAC_SECRET` and distinct labels, never stored. The checkout token (httpOnly cookie `leal_ck_<reference>`) can save, pay, cancel, and read the status route. The link token (booking id and `token_version`) is in the email as `/bookings/<ref>/open?token=`: that route checks it, sets the httpOnly view cookie `leal_bv_<reference>` (60 days), and answers 303 to the clean `/bookings/<ref>`, so the token never stays in the address bar, history, replay, or request logs; an old `?token=` link is sent through `/open` first. The view cookie can only view. A payment's cancel URL carries a third HMAC (`paymentCancelToken`, of the payment id) so a cross site GET cannot expire an open session. On deployments both cookies take the `__Host-` prefix. Wrong or missing token: the 404 page; 30 failed checks in 10 minutes for one address and reference block further checks there (`api.rate_limit_retry_after` peek, then `consume_rate_limit` on failure), so a shared address never locks others out of their own booking. Booking pages: `noindex`, `Referrer-Policy: no-referrer`; PostHog, Sentry, and Vercel Analytics drop the token from URLs and from replay Meta events (`scrubRecordingEvent`).
- **Payment attempts:** besides 3 attempts per booking, at most 6 per address in 10 minutes (`platform.paymentRateLimit`, counted before `checkout_start_payment`) against card testing. The browser is sent only to `https://` XPay pages (`isXpayPage`: `xpay.app` or a subdomain; S1 confirms the host).
- **Security headers** (`src/lib/security/headers.ts`, every response): a full Content Security Policy (self, Supabase, Turnstile, Vercel's toolbar; `'unsafe-inline'` scripts for Next's bootstrap, `'unsafe-eval'` only in dev; `frame-ancestors 'none'`, `form-action 'self'`, `object-src 'none'`), `X-Frame-Options: DENY`, `nosniff`, a Permissions-Policy, HSTS.
- **What counts as a deployment** (`isDeployment()`): `VERCEL_ENV` production or preview, or any `NODE_ENV=production` run unless `LEAL_LOCAL_RUN=1` (set by `scripts/e2e.mjs` and the CI build). Secrets, Turnstile test keys, the fake provider, and the outbox fail closed on a deployment.
- **Email door** (`src/lib/email/`): four hand written templates (tourist confirmation and refund notice in the booking's language, ops booking and ops alert in English, no tourist contact details in ops emails). Sent with `Idempotency-Key` `<booking id>:<kind>` and marked sent (`*_email_sent_at`) only after Resend accepts. Without Resend settings on a deployment, email is skipped with a Sentry warning and the flow continues (the booking page is the confirmation).
- **Return and booking pages:** the return page polls `/api/checkout/<reference>/status` every 2 seconds and from 5 seconds on lets the server look the payment up at XPay (at most every 5 seconds per payment). The booking page shows confirmed, confirming, refunded, expired, or cancelled; it never selects the tourist's contact columns.
- **Audit:** booking status changes, payment and refund creation and status changes, actor `system` on tourist and webhook paths; the audit page names them by booking reference.
- **Account access (spec 0012):** without a token, the booking page also opens view only for a signed in tourist when `api.my_booking_access(reference)` says yes under their own session (Tourist accounts below); that check is never counted toward the failed token limit.

## Tourist accounts (position 14, spec 0012)

- **Optional, view only, guest checkout unchanged.** A tourist signs in with only their email at
  `/sign-in` (since spec 0016; `/bookings` sends a signed out visitor there): an 8 digit code made by
  Supabase Auth and sent by us (the email's one tap link was removed by spec 0021: a link someone
  sends you could sign you in to their account). Since spec 0019 checkout fills the account's email
  and saved details for a signed in tourist; the booking link and cookies work as before.
- **Who is a tourist:** an `auth.users` row with `app_metadata.account = "tourist"` (only the secret
  key writes it) and no `staff_members` row. Sign up also stores `app_metadata.tourist_email`, the
  address it proved. The guard trigger `staff_members_tourist_guard` refuses a
  staff row for a marked user (`tourist_account`); staff creation and `admin:create` say so via
  `api.is_tourist_email` (service role). Public sign up stays off.
- **Sending a code** (`requestTouristCode`, `src/lib/tourists/actions.ts`): Turnstile (action
  `tourist_sign_in`), the email's shape, then `api.consume_rate_limit` with `tsign:ip:<client hash>`
  (5 per 10 minutes) and `tsign:email:<HMAC of the email>` (3 per 10 minutes), then a global cap for
  everyone together (AC-9b, owner 2026-12-06): `tsign:global:hour` (20), then `tsign:global:day` (30
  since spec 0033, 50 before; a Sentry warning from the 15th), sized with the staff and custom trips caps so
  booking emails keep 30 of Resend's free 100 a day; over either, `busy` for every email and a Sentry error. Past those, the same answer at exactly `platform.touristSignIn.answerMs` (1.5 s) for every email; the work runs in
  `after()` (`src/lib/tourists/send-code.ts`, secret key): a staff email gets nothing; otherwise the
  user is created unconfirmed with the mark (an existing one is fine only when `is_tourist_email`;
  a plain user `generateLink` made because the purge raced the request is deleted again),
  `auth.admin.generateLink({ type: "magiclink" })` gives `email_otp` and `hashed_token` (it sends no
  email), and the email door sends the code only (spec 0021; `Idempotency-Key`
  `tourist-sign-in:<user id>:<sha256 prefix of hashed_token>`). A new request replaces the last
  code. `/bookings/sign-in` stays for links sent before spec 0021: it reads nothing and points to
  the code.
- **Checking a code** happens in the browser (`verifyOtp`, type `email`, so
  Supabase's per address limit applies to the real visitor and `@supabase/ssr` sets the cookies;
  the one exception is spec 0020's confirmation email link, verified on the server, see below);
  `confirmTouristSession` then signs out (this browser only) any session without the mark. Code
  sessions carry `amr` `otp`, which is why staff need `password` (Staff auth above).
- **Reading bookings** is decided in Postgres under the tourist's own session: `private.tourist_email()`
  (the caller's lowercased email when confirmed, marked, not banned, not deleted, not staff, and still
  equal to `app_metadata.tourist_email`, so moving the account to another address matches nothing),
  `api.my_tourist_email()`, `api.my_bookings()` (`lead_email` match; `CONFIRMED`, `COMPLETED`, and
  the three cancelled states; upcoming confirmed first, at most 100; latest refund label without
  duplicate payment refunds; agency name in Arabic when set, since trips have no Arabic title), and
  `api.my_booking_access(reference)`. Tourists get `execute` on these three only; every staff policy
  and function refuses them. Index `bookings_lead_email_idx`.
- **Session split (AC-10):** `getStaffSession` returns `tourist` for a marked session, so staff pages
  send it to `/bookings`; `/bookings`, `/bookings/sign-in`, `/bookings/<reference>/sign-in` (spec
  0020), `/sign-in`, and `/account` send any other session to `/staff`. "Sign out" signs out tourist sessions only.
- **Purge:** pg_cron `purge-unconfirmed-tourists` (daily 00:41 UTC) runs
  `private.purge_unconfirmed_tourists()`: marked users never confirmed whose creation and last code
  (`recovery_sent_at`, else `confirmation_sent_at`) are both over 24 hours old; one audit entry
  (`tourist.purged_unconfirmed`, count only). Confirmed accounts are kept (the tourist deletes their
  own in Settings since spec 0016, or the owner on request in the dashboard; bookings stay). The G3
  wipe removes every pre-launch tourist account (owner 2026-12-06, spec 0017).
- **Privacy:** events `tourist_code_requested`, `tourist_signed_in` (`method` `code`, or
  `booking_email` since spec 0020; `link` until spec 0021), `my_bookings_viewed` (count
  bucket), `tourist_signed_out`, never with the email, user id, or a reference; inputs are masked in
  replay and the shown email is `data-ph-mask`; `/bookings` pages are `noindex`, `no-referrer`. The
  sensitive address keys are stripped from a parameter style fragment too (`#access_token=…`).
- **Cloud settings it depends on** (owner, before the merge): sign up off, email provider on with
  "Confirm email" and "Secure email change" on, Email OTP length 8, OTP expiry 600 s (local
  `config.toml` matches). After the merge, "Require current password" on: `changeOwnPassword` sends
  `current_password`, so a session made from an emailed code cannot set a staff password through
  Supabase directly.

## Account menu, sign in page, and Settings (position 14b, spec 0016)

- **Header.** `AccountControl` (server) decides from the session's signed claims only, with no
  database read: "Sign in" (a link to `/sign-in?next=<this page>`), the tourist's `AccountMenu`
  (native `popover`: email masked in replay, My bookings, Match marked Soon and `aria-disabled`,
  Settings, Sign out), or "Staff area" for any other session. The checkout header has none of it.
  The Sign in link's `next` (`headerSignInNext`) drops `token`, `access_token`, `refresh_token`, and
  `code`, and is left out on both sign in pages, so a link's token never reaches a link.
  `/account` is a public page for recording: `isStaffPath` matches only `account/password` and
  `account/two-step` (the staff layout's `StaffPrivacy` guards those).
- **`next`.** `afterSignInPath` (`src/lib/tourists/paths.ts`) keeps a same site path (`safeNextPath`:
  one leading `/`, no backslash, every parameter kept), never `/sign-in` itself, else My bookings.
  The browser goes there with `router.replace` after `confirmTouristSession`. `next` is in
  `SENSITIVE_PARAMS`, so analytics, replay, and Sentry never record it. Sign out goes back to
  `returnTo`, or home from My bookings, booking pages, and Settings.
- **What an account remembers** sits in `user_metadata`, written by the tourist's own session (no
  secret key) and validated on every read, because the user can write it: `locale` (the email
  language, read fresh with `getUser` on Settings, used by `sendTouristCode` for an existing tourist,
  else the page's language) and `currency` (saved by `setDisplayCurrency` for a tourist session, best
  effort; `confirmTouristSession` sets it as the currency cookie from the fresh token's claims).
  Nothing reads `user_metadata` for access: the mark stays in `app_metadata`.
- **Sign out everywhere** is `auth.signOut({ scope: "global" })`: every refresh token ends at once,
  other devices' access tokens last until they expire (JWT expiry 1 hour; the page says "within an
  hour"). **Delete account** calls `api.delete_my_account()` (security definer, migration role, empty
  search path, `authenticated` only, no argument): it refuses anyone `private.tourist_email()` does
  not count (`not_allowed`: no stored mark, a staff row, banned, unconfirmed, or a gone user), writes
  `tourist.account_deleted` (actor role `tourist`, entity `tourist`/user id, no values), deletes the
  caller's `auth.users` row, and deletes Supabase Auth's log rows of the account
  (`auth.audit_log_entries` by `actor_id` or `traits.user_id`; they hold the email and network
  address and have no foreign key), all in one transaction. The log part is best effort: without the
  right, the function returns `false` and the app raises a warning. Bookings, payments, and booking
  tokens are untouched; a new account with the same email sees them again. The app then clears this
  browser's cookies (local sign out, or removing `sb-*-auth-token*` itself if that fails) and shows the
  notice on `/sign-in`; a refused tourist goes to `/sign-in`, which offers sign out.
- **Strings:** `signIn.*`, `touristAccount.menu.*`, `touristAccount.settings.*` (`account.*` belongs to
  the staff password page).

## Discovery pages (position 06a, spec 0005)

- **One anonymous read, filtered in TypeScript.** `/`, `/trips`, `/destinations/<slug>`, and the sitemap read every visible trip once per request (`loadVisibleTrips` in `src/lib/discovery/queries.ts`: explicit columns, the agency, the destination, the first photo; React `cache()` per request) through `createPublicClient()`, so row level security alone decides visibility. Search, filters, sort, paging, destination tiles, partner agencies, price bounds, and sitemap entries are pure functions in `src/lib/discovery/` over that array. The read stops at `platform.listingLoadCap` (500) and raises an alert there: past it the listing must move into SQL.
- **Next open dates** come from `api.trips_next_departures(p_trip_ids, p_cutoff_hours)`, security definer, anon only: one row per visible trip among at most 48 ids, the earliest scheduled date after the sales cutoff (clamped 0 to 168 hours) with a free seat, chosen among the same 60 earliest open dates the trip page lists, counted by `private.departure_seat_counts` (rule 1). A page asks once for its own cards.
- **URL state** (`src/lib/discovery/params.ts`): `q`, `min`, `max`, `dur` (repeated or comma list), `sort`, `page`; a value counts only when valid and not its default, so a GET form sent without JavaScript equals a tidy link. Destinations are routes, not a parameter. A page past the end redirects (307) to the last page; page 1 never redirects. Searched, filtered, or sorted lists and empty destination pages are `noindex, follow`; every page's canonical is itself.
- **Content admins set:** `trips.is_featured` (home row: flagged trips newest first, then the newest others, 6 in all), `destinations.image_path` (`destinations/<id>/<uuid>.jpg`), `agencies.tagline`, and the one row table `site_settings` (`hero_image_path`, `site/hero-<uuid>.jpg`; seeded by the migration, never added or removed). Image guards check the confirmed file in the media ledger (JPEG, 5 MiB) as the logo guard does; reservation accepts those two folders for admins only (spec 0027). Actions live in `src/lib/content/` (destinations, hero) and `src/lib/admin/actions.ts` (`setAgencyTagline`); a refused save removes only its own new upload, a replaced file is removed after the save.
- **Who reads `site_settings`:** anonymous visitors read `hero_image_path` only; signed in users read `id` and `hero_image_path` (migration `site_settings_read_grants`), never `updated_by` or `updated_at`: who changed it is the audit log's job. If the dates call fails, `loadCardDepartures` alerts and the cards render without a date line (never "No dates available yet").
- **Search text stays private:** `q` joins the parameters `stripSensitiveParams` removes from what PostHog, session replay, and Sentry receive (the Sentry `Referer` header is denied and scrubbed too; PostHog heatmaps are off and object keys that are addresses are rewritten); the analytics events (`homepage_viewed`, `search_submitted`, `filters_applied`) carry counts and codes only.
- **Header and footer:** `PublicHeader` takes `search` (`full` on trip pages: an inline field from 1024px and an icon below; `icon` on destination and agency pages; `none` on home, listings, checkout, and booking pages) and, since 08a, `nav` and `currency` as opt-ins. `LocaleSwitch` keeps only the listing parameters when it switches language, never tokens. `PublicFooter` closes the discovery pages.
- **Search matching and suggestions (owner 2026-12-21):** `foldSearchText` (`src/lib/discovery/search-text.ts`) folds case, Latin accents, Arabic harakat and tatweel, and the letter forms أإآٱ→ا, ى→ي, ة→ه, ؤ→و, ئ→ي on both sides, and every query word must start a word of the English or Arabic title, summary, destination, or agency name. `/api/search/suggestions` (static, `revalidate` 3600, rebuilt by `revalidatePublicPages`) serves a small index built by `buildSuggestIndex` from `loadVisibleTrips`; the `SearchSuggest` combobox loads it once and ranks in the browser (`suggest`: 2 letters at least, prefix before word start before contains; 3 destinations, 5 trips, 2 agencies). It holds only public listing text.
- **Photo credits (spec 0026):** `destinations.image_credit` (one line, 160 characters) and `image_credit_url` (https, only with a credit), set by admins (Admin → Destinations) or `npm run destinations:photos` (Wikimedia Commons photos in `scripts/destination-photos/data.mjs`, shrunk to 2400px). The guard clears both when the image goes or changes without a new credit. Pages read them with a separate cached read (`loadDestinationCredits`) that builds without them (42703, before the migration is live); `PhotoCredit` shows "Photo: <credit>" over the photo (linked in heroes, plain text in cards), only for the destination's own photo, never for a trip cover standing in.
- **Audit:** `trip.updated` (featured), `destination.updated` (image and its credit; a name change stays `destination.renamed`), `agency.updated` (title), `site_settings.updated` (hero), each in the same transaction; the audit page shows "Site settings" with the subject "Home page".

## Display currency (position 06b, spec 0005 slice 06b)

- **Display only.** Visitors pick EGP or one of 31 currencies (`platform.displayCurrencies`; Popular row EGP, USD, EUR, GBP, SAR, AED; spec 0016) in the currency window (`CurrencyPicker` opens `CurrencyWindow`, a native modal `<dialog>` the size of the screen less a margin, with names from `Intl.DisplayNames`; discovery, trip, and Settings pages only, never checkout, payment return, booking, staff, or the admin preview). It needs JavaScript since spec 0016. The choice is a cookie `leal_currency` (`__Host-` on deployments, httpOnly, one year) set by the server action `setDisplayCurrency`, which goes back to a same site path without `min`, `max`, `cur`, and `page` (`safeReturnPath`). Estimates ("about USD 29") sit under the EGP price on cards and the trip page price block and bar; EGP is always shown and always charged. No booking, payment, email, or admin screen carries a converted amount.
- **Integer maths only.** `fx_rates.per_egp_e10` is units per EGP times 10^10; `convertPiasters` rounds half up with BigInt (`floor((p × r + 5×10^11) / 10^12)`), and the listing's price filter in a display currency turns typed bounds into piaster bounds with the same rounding (`piasterBounds`), so a card showing "about USD 29" is found by a minimum of 29 and not by 30. The URL's `cur` decides how `min` and `max` are read (EGP without it); `cur` without a bound never reaches a link; a `cur` without a fresh rate drops the price filter with a notice (`priceFilter` in `src/lib/fx/filter.ts`).
- **Rates.** `fx_rates` (the 31 codes; public read, no direct writes) is written only by `api.apply_fx_rates` (service role): all or nothing, allowlist and every configured code, whole positive values, plausibility band (0.2 to 5 times the stored rate, or, with none stored, one tenth to ten times that currency's rate in the 2026-12-06 feed, listed in migration `account_settings`), older answers ignored (and answers as new as the stored ones, once every currency is stored: while some are missing such an answer adds them), future times clamped. Per-request pages read it once per request (`displayContext`, React `cache()`); cached pages carry the fresh rates from the public layout and the browser draws the estimate (see Caching and CPU); rates older than `platform.ratesMaxAgeDays` (3) hide every estimate and the picker says they are unavailable.
- **Refresh.** pg_cron `refresh-fx-rates` at minute 25 runs `private.fx_refresh_tick()`, which posts `/api/cron/refresh-rates` with the `CRON_SECRET` bearer when the Vault secrets `fx_refresh_url` and `reconcile_secret` exist (cloud only; quietly nothing otherwise). The route fetches `https://open.er-api.com/v6/latest/EGP` only when a currency is missing or the feed's next update passed (GET, 5 second timeout, no credentials), parses strictly, and applies with the secret key; a failure keeps the old rates and warns, and once stored rates are older than the limit each failure is a Sentry error. The feed's terms require the credit link "Rates by Exchange Rate API", shown in the note and the picker.

## Agency pages (position 08a, spec 0006 slice 08a)

- **Derived, not a new read.** `/agencies` lists every active agency with a visible trip, straight from the discovery pages' `loadVisibleTrips` array (its agency embed gained `slug` and `office_area`): distinct agencies, trip counts, the page language's collator on the shown name (`name_ar` on Arabic pages when set), ties by slug, search over name, Arabic name, title, and office area (`src/lib/agencies/listing.ts`). URL state is `q` and `page` only (`params.ts`), paged with the shared generic `pageOf`. No definer function was added.
- **The profile** `/agencies/<slug>` adds two anonymous reads (`src/lib/agencies/queries.ts`): the agency's public columns (row level security returns no row for a disabled agency, so the page is the 404) and its `agency_media` rows in order. Its trips are the same array filtered by agency id, shown through `ListingView` with no destination chips and `h3` card titles. Pages render on every request (`connection()`). Metadata: About's first 150 characters cut at a word (`descriptionFromAbout`), else a fixed sentence; Open Graph image = first agency photo, else the logo; `noindex` for a searched, filtered, sorted, or tripless profile and a searched list. The sitemap adds `/agencies` and every listed agency, dated by its newest visible trip.
- **`agency_media`** (migration `agency_media`) mirrors `trip_media`: paths `agencies/<agency id>/<uuid>.jpg` / `.mp4` + `-poster.jpg` (a logo is `logo-<uuid>.<ext>`, so the two never clash), 25 photos and 5 videos (`private.media_limit()`, migration `media_limits`, owner 2026-12-12) counted under a row lock on the agency (`private.guard_agency_media`, pgTAP `081` races two sessions), only `position` and `caption` change, editable while the agency is disabled. Anon reads rows of active agencies (the policy reads `agencies` under anon's own RLS), never `created_by`; agency logins read nothing; the secret key has no right. Audited `agency_media.created` / `.deleted` (moves and captions are not), named by agency on the audit page.
- **No contact details in public agency text** (AC-7, rule 3): About, the title, the office area, both names (Q27), and photo captions refuse an email address, a web address (a scheme, `www.`, or a common web suffix such as `.com` or `.eg`), or 9 or more digits with up to 3 separators between each (spaces, dots, any dash, brackets, slashes, underscores, pipes, plus, quotes, bullets; never commas or colons), plus social handles, a space before the dot, and spelled out `[at]`, `(dot)`, `[.]`, `dot com`. Bidi overrides and a direction mark beside `.` or `@` are refused; invisible characters and combining marks are removed, NFKC applied, and full stop lookalikes read as `.` before matching; phones are checked with spaces removed (migration `contact_rule_hardening`). Known gaps, accepted: Cyrillic lookalike letters in a domain, digits newer than Postgres' Unicode tables. The rule lives twice and must stay in step: `containsContact` (`src/lib/agencies/contact.ts`, in the Zod schemas) and `private.contact_in_text`, called by `guard_agencies` (migration `agency_contact_rule_names` adds the area and names) and `guard_agency_media` (security definer) rather than a check constraint, so no writing role needs execute rights and text saved before the rule never blocks an unrelated change. Refusals are `contact_in_text`.
- **Admin writes** (`src/lib/agencies/actions.ts`, admin session only): `updateAgencyProfile`, `prepareAgencyLogoUpload` + `setAgencyLogo` (the browser shrinks a logo to 512px: opaque → JPEG, transparent → PNG or WebP, over 1 MiB → WebP, else refused), and the five media actions. File cleanup is shared with trips in `src/lib/media/server.ts`: a refused registration removes only uploads nothing uses (`unreferencedFiles`, which for agencies also counts every logo), a replaced logo's old file goes after the save. The admin `MediaManager` serves both owners (`owner: { kind: "trip" | "agency", id }`).
- **Links:** the home partner row items and "See all agencies", the trip page agency block (logo, name, area, "Operating since", link; spec 0003 AC-21), the footer's "All agencies", and `PublicHeader`'s opt-in `nav` ("Agencies" from 640px; off on checkout, payment return, and booking pages). `agency_viewed` (slug and locale only) fires once per profile load.

## Agency verification (position 08b, spec 0006 slice 08b)

- **Private record, one public fact.** Migration `agency_verification`: `agency_verifications` (one row per agency: status `pending`, `under_review`, `approved`, `more_info_required`, `rejected`, `suspended`; notes up to 2000) and `agency_verification_items` (one per agency and requirement: value up to 300, optional document, a "checked" mark with who and when). Every agency has a record: the migration seeded existing ones and `agencies_create_verification` adds one per new agency. Admins only (row level security, column grants: `status`, `notes` on records; `value`, `document_path`, `checked_at` on items; no insert on records, no delete anywhere). Agency logins, anon, and the secret key read nothing from the tables (the secret key bypasses row level security on `storage.objects`, so it could read the bucket; no code path does). The only public output is `agencies.verified_at` (anon column grant, asserted in pgTAP `020` and `090`).
- **`verified_at` only from the status trigger.** `private.sync_agency_verification` (after insert or a status change) sets it into Approved and clears it out of Approved, in the same transaction. `guard_agencies` (carried forward with every earlier rule) refuses any change to it below trigger depth 2 and nulls it on insert, so no caller writes it directly (only a superuser switching triggers off could). The depth rule trusts every trigger that updates `agencies`: a new one must never copy a caller's value into `verified_at`.
- **Suspended disables.** The same trigger sets `disabled_at` with the reason "Verification suspended" unless the agency is already disabled (`agency.disabled`, audited as the admin), so its trips, page, list entry, and new holds go at once; existing holds and confirmed bookings follow spec 0004 AC-34. `guard_agencies` refuses Enable while the status is Suspended (`verification_suspended`); leaving Suspended never re enables. `saveAgencyVerification` re syncs the login's ban on every Suspended save, so a retry after `ban_sync_failed` converges.
- **Audit without values** (`private.audit_agency_verification`, not `audit_row_change`, which records column values): `agency_verification.created` / `.<status>` with old and new status, `.updated` with no values for a notes only save, and `agency_verification_item.updated` with `{checked}` only. The audit page names an item "agency, requirement label".
- **Approval needs every check** (amended 2026-11-20, migration `verification_approval_requires_checks`): the record guard refuses a move into Approved until each name in `private.verification_requirements()` has a checked item (`unchecked_items`), and the item guard refuses clearing any mark while the record is Approved (`verification_approved`). Every item write locks the record row first, so an approval and an untick serialize.
- **Items and documents.** The requirement list is `platform.verificationRequirements` and `private.verification_requirements()`, which must stay equal (changing it is a migration); labels in `admin.verification.requirements`. The item guard sets the mark's time and admin itself, keeps a kept mark's original time, and clears the mark when the value or document changes. Documents live in the private bucket `verification` (10 MiB; PDF, JPEG, PNG, WebP) at `<agency id>/<uuid>.<ext>`; storage policies are admin only with no update policy, and a file an item points at cannot be deleted (no swap behind a checked mark); the item guard checks the declared type matches the extension and the size, and `setVerificationDocument` checks the stored bytes' signature (`matchesDocumentType`) and replaces only over the path it read (`item_changed` otherwise). The browser uploads with the admin's session to a path `prepareVerificationDocument` made; `openVerificationDocument` returns a 60 second signed link the tab navigates to. Actions: `src/lib/verification/actions.ts`; reads: `queries.ts`; pure rules (count, confirmation, pill tone): `logic.ts`.
- **The mark** (`VerifiedBadge`): agency page header and trip page agency block with the "i" explanation (`VerifiedInfo`: hover, keyboard focus, tap; Escape closes; the text sits in the flow under the mark), and the plain mark on agency cards, trip cards (agency line), and the home partner row. `verified_at` rides the existing reads: the visible trips agency embed, `TRIP_PAGE_COLUMNS`, and `loadAgencyBySlug`. The wording is a draft until the owner approves it (launch gate).

## Agency portal (position 07, spec 0007)

- **Agency self service (owner 2026-12-11, migrations `agency_self_service` and `agency_self_service_fixes`; no spec, owner's choice):** an agency login now also writes, through row level security and the guards, its own agency's public text (`guard_agencies`: name, Arabic name, about, tagline, office area, founding year, logo; never `verified_at`, disabled state, or slug), its own trips (`trips_*_own`; created as drafts, published live at once, never featured; `hidden_by_admin`, set by an admin's unpublish or hide, keeps the agency from publishing; at most 20 drafts), their media (`trip_media_*_own` and storage `media_agency_trip_*`, at most 4 unused files), and their departures (`departures_*_own`; cancelling with bookings is allowed for everyone, moving one with bookings is not). Trip text follows the contact rule for every caller (`trips_text_guard`, changed strings only). `trips.unlimited_seats` lifts the cap in `private.departure_seat_counts` (100000 available). A confirmed booking on a cancelled departure never completes and its settlement is never processed or paid (`operations_tick`, `settlements_refund_review_guard`); an admin may cancel and refund it at any time, the admin bookings page lists them (`api.admin_bookings_on_cancelled_departures`), and the cancel action also emails the team once per booking. Reviews: `docs/reviews/2026-12-11-agency-self-service-*.md`.
- **Five definer functions were the agency's first door** (migration `agency_portal`; `agency_trips` and `agency_departures` include drafts since `agency_self_service`): `api.agency_profile()` (public columns and private contacts, never `notes`), `api.agency_trips()` (published and unpublished, never drafts, with the next scheduled date), `api.agency_departures(...)` (live counts from `private.departure_seat_counts`, available clamped at 0, upcoming or past and cancelled, one departure by id, `total_count` as a window count), `api.agency_bookings(...)` (only bookings ever confirmed; views `upcoming`, `past`, `recent`), and `api.agency_set_departure_seats(id, seats)`. Each scopes to `private.my_agency_id()`, so an admin, a temporary password login, and a disabled agency get nothing. Page size (1 to 100), seats (0 to 500), and the contact window live in SQL; `authenticated` is the only grantee (pgTAP `005`). The agency still reads no table directly, and `agency_contacts` select is now admin only.
- **Lead traveler contact window** (owner, 2026-10-14): the lead's name (traveler 1) and phone come back only for `CONFIRMED` or `COMPLETED` bookings whose departure is later than now minus 168 hours, and never in the `recent` view (dashboard). `platform.agencyContactDays` (7) is display text only. Email, nationality, other travelers, and payments never reach the agency. Reads are not audited (noted for G2); cells are masked from recordings.
- **The seat write** locks the departure (`for update`; checkout and payments take it after their own locks, so no new deadlock path), refuses in order `not_found`, `departure_cancelled`, `departure_departed` (`clock_timestamp()`), `invalid_seats`, `allocation_below_floor` with `{floor, confirmed, held}` read under the lock, and writes nothing for an unchanged value. `private.guard_departures` lets a non admin through only for an UPDATE by the trip's agency on a scheduled, future departure of a published or unpublished trip that changes nothing but `allocated_seats`; its seat checks then run again. The audit trigger records `departure.updated` with the agency user and role. pgTAP `071` races a cut against a hold and against a late confirmation, both orders.
- **Pages** (`src/app/[locale]/(staff)/portal/`): `layout.tsx` (header, `PortalNav`, `requireStaffPage("portal")`, which each page repeats), dashboard, trips, trip departures with `PortalSeatEditor`, bookings (plain GET filters `when`, `trip`, `ref`, `departure`, `page`; foreign or invalid values dropped; a malformed reference matches nothing; a valid one ignores `when` and `trip`, like `departure`), profile (read only, then the own login form), and a portal `not-found.tsx`. Data in `src/lib/portal/` (`queries.ts` calls the functions with the user's session, never `{ get: true }`; `params.ts`, `labels.ts`, `schemas.ts`, `actions.ts`). Lists page 25 at a time; a page past the last redirects (307). Tables are one markup: below 640 pixels each row is a card whose cells show their `data-label`. `ref` is a sensitive parameter (`stripSensitiveParams`). No analytics events.

## Comparison (position 09, spec 0008)

- **No new database surface.** `/compare?trips=<slug>,<slug>[,<slug>]` renders on every request: `parseCompareSlugs` (`src/lib/compare/params.ts`: first parameter only, trimmed, lowercased, deduplicated, slug pattern, first 3 in order), one anonymous trips read (`loadComparedTrips`, RLS decides visibility; unknown, unpublished, or disabled agency slugs come back as `dropped` and show a notice), and `api.trip_departures` per trip with `Promise.allSettled` (`loadCompareDates`; a failed call shows "Dates unavailable right now" for that trip and raises an alert).
- **One wording.** `buildCompareRows` (`src/lib/compare/rows.ts`, pure, takes the root translator) builds the AC-5 rows from the same helpers as the trip page and card: `priceView`, `extraCostMessage`, `CANCELLATION_RULES` (`src/lib/trips/display.ts`, extracted from `TripPageView`), `durationMessage`, `inclusionsWith`, `groupItinerary`, `galleryOrder`, `seatState`, and the `trip.*` and `discovery.card.*` messages. The 06b estimate sits under the adult price. Columns keep the address order; nothing is sorted, scored, or coloured (rule 2). The unit test's translator fails on any key missing from `messages/en.json`.
- **Rows added 2026-12-21 (owner):** "Departure location", the agency's transport texts under "Transportation" (each under the trip page's label), and "Suitable for" (audience, then the minimum age); "Pickup" reads "Meeting point". The map link is not shown here.
- **Picks live in the browser** (`localStorage["leal_compare"]`, at most 3 `{ slug, title }`, Zod checked in `src/lib/compare/picks.ts`; a fourth replaces the oldest). One module store (`src/components/compare/compare-store.ts`, `useSyncExternalStore`, empty server snapshot, `storage` event for other tabs, memory fallback) feeds `CompareToggle` (card cover corner, trip page Dates heading), `CompareBar` (mounted after the footer on home, `/trips`, destination, agency, and trip pages; one polite status region), and `CompareReserveRow` (the trip page's phone Reserve bar). Only slugs leave the browser, in the address. `compare_started` fires on this tab's first pick, `compare_viewed` once per slug list with 2 or more trips.
- **The table** (`CompareTable`) is a real `<table>`: below 1024 pixels it scrolls in a focusable region with a sticky header, a sticky 96 pixel label column at the start edge, 144 pixel columns, and snapping; from 1024 pixels equal columns and a header sticky to the page. `/compare` is `noindex`, canonical without parameters, out of the sitemap; the language switch keeps `trips` there only. The page refreshes when its tab is shown again.

## Admin operations (position 11, spec 0009)

- **Settlements** (migration `admin_operations`, brief section 18): one per booking that reaches CONFIRMED, created in the same transaction by the `bookings_create_settlement` trigger; the guard fills every value from the booking (gross = total, commission = floor(total x commission_bps / 10000) from the snapshot, eligible 24 hours before departure, mirrored by `platform.settlementEligibleHoursBeforeDeparture`). States are the brief's five. `payments_hold_settlement` holds it ("Booking refunded", `booking_refunded_at`) when the confirming payment moves PAID -> REFUND_PENDING by any path (admin cancel, a dashboard refund adopted by the recheck), or flags a payout already made ("Refunded after payout"); a duplicate payment's refund leaves it alone (another payment of the booking is still PAID). Admin moves (`public.update_settlements`, invoker, 1 to 100 rows of one agency, locked in id order, whole batch or nothing, refusals name the first booking by reference) are enforced again by the settlement guard: Eligible -> Processing -> Settled (payout reference, paid on date between the booking date and today in Cairo), Held with a reason, release by the clock; process, settle, and release are refused once refunded; Settled is final. `booking_refunded_at` is outside the admin column grant. Nothing moves money (rule 6). `private.backfill_settlements()` covered bookings confirmed before the migration (refunded ones start held).
- **Payout details** (spec 0028, migration `agency_payout_details`): where an admin sends a settlement by hand (rule 6 stands). `public.agency_payout_details` is append only with no grants, the newest row per agency in use; read through `api.payout_details()` (an agency its own, admins all, one agency's earlier rows on request), written only by `api.save_agency_payout_details` (service role) after the portal action checked the password again. The required step: portal pages use `requirePortalPage` (`src/lib/portal/session.ts`; Bookings and the step itself use `requireStaffPage`), and `private.require_payout_details()` refuses an agency login's publish or new date (`payout_details_required`). Audited as `agency_payout.*` with the last 4 characters only.
- **Operations job** (`private.operations_tick()`, pg_cron `operations-tick` every 15 minutes in every database, no network): settlements become ELIGIBLE once due, and CONFIRMED bookings become COMPLETED 24 hours after departure (the bookings guard's system branch), locking rows in id order and skipping locked ones; audited as `system`. e2e uses `makeSettlementEligible` (`e2e/support/db.ts`), never the schedule.
- **Admin cancel** (`api.admin_cancel_booking`, security definer, granted to `authenticated`, body checks `is_admin()`; called with the admin's own session so the audit names the admin): locks booking then the confirming payment (no departure lock), recomputes the refund percent with `clock_timestamp()` (customer strictly before departs_at - free_cancellation_hours from the snapshot: 100, else 0 unless "Refund in full anyway"; agency or Leal: 100) and refuses `outcome_changed` when the page showed another (`refundPercent` in `src/lib/bookings/cancellation.ts` is the same rule for display), cancels with the initiator's state, and for a full refund of a PAID payment writes REFUND_PENDING and one refund (reason `booking_cancelled`, `created_by` the admin). A payment already refunded outside the app gets no second refund. The bookings, payments, and refunds guards gained admin branches reachable only through this function (admins hold no write grant there); the payments and refunds branches require the booking cancelled in the same transaction (`cancelled_at = now()`), and only that branch creates `booking_cancelled` refunds. After the commit `cancelBooking` (`src/lib/admin/operations-actions.ts`) calls `requestRefund`, sends the cancellation email (kind `cancellation`, `cancellation_email_sent_at`, retried by the recheck), alerts `refunded_after_payout`, and sends `cancellation_requested` (initiator and percent only). pgTAP `101` races the cancel against a refund event both ways.
- **Search and pages**: `public.admin_search_bookings` (invoker; reference in any case, customer as email, the last 9 phone digits, or an escaped lead traveler name; agency, trip, Cairo date range; status with "Expired" exactly `holdEndedWithoutPayment`; expired holds hidden by default), `public.admin_payment_counts`, `public.admin_list_settlements` (filtered count and total in SQL). Pages `/admin/bookings`, `/admin/bookings/[reference]` (snapshot, contacts masked from recording, payments and refunds through the shared `booking-money.tsx`, settlement panel, append only notes, cancel panel with a confirmation dialog, outside refund warning, the acting admin), `/admin/payments` (status tabs with counts), `/admin/settlements` (checkboxes pointing at one batch form, totals per agency), and `/admin/audit?booking=<reference>`. `customer` is stripped from analytics addresses.


## Tourist password and saved cards (spec 0029)

- **Password** (migration `tourist_password`): Supabase Auth holds it; only our server sets it, with the
  secret key, in the same call as the mark `app_metadata.password_set`. `private.tourist_email()` (behind
  every tourist read) counts a session with `amr` `password` only while the mark is there. Adding,
  changing, and removing (`src/lib/tourists/password-actions.ts`) need an `otp` entry in the signed
  `amr` from the last `platform.touristPassword.codeMinutes`. Every change ends every session; this browser
  is signed back in. Password sign in runs on the server: Turnstile (`tourist_password_sign_in`), an
  address limit, `is_tourist_email` (so no staff email reaches Supabase Auth from here), the lock, and one
  answer after one fixed time. The emailed code is the only way back; there is no reset email. The cloud
  setting "Require current password" stays on.
- **Sign in page layout** (spec 0036, owner 2026-12-31): `/sign-in` opens on the password form; "Forgot
  password? Continue with code" and "Don't have an account? Sign up" open the same code steps, and a
  right code is followed by an optional password step (`SetPasswordStep`, which posts to
  `saveTouristPassword`, so the server rules above decide). Settings' `confirm` mode skips that step.
- **Continue with Google** (spec 0037): `src/lib/auth/google.ts` (the one door for the Google OAuth
  client) and `/api/auth/google/start` and `/callback`. Our server runs the code flow (PKCE, state,
  nonce in a signed ten minute cookie), takes only the verified email, and signs in that email's
  tourist account like spec 0020's link (`prepareTouristSignIn`, server `verifyOtp`), so Supabase sign
  ups stay off and staff emails get nothing. No button without `GOOGLE_OAUTH_CLIENT_ID` and
  `GOOGLE_OAUTH_CLIENT_SECRET`.
- **Saved cards** (migration `saved_cards`, off unless `SAVED_CARDS` is `on`, or `live` with a live key;
  `savedCardsEnabled()` in `src/lib/payments/index.ts`): the provider keeps the card and offers it on its
  own page; `public.saved_cards` (no grants) holds its reference, type, last 4, and expiry. `payBooking`
  adds `customer` (an HMAC reference) for a signed in tourist who ticked the box or has a card; the XPay
  adapter falls back to a plain payment **only** on 400 or 422, under the key `<payment id>:plain`, so an
  uncertain answer never leads to a second session. `payments.save_card_for` marks who asked;
  `keepPaidCard` stores the card after PAID, last in `afterPaymentResult`. Removing asks the provider
  first. Nothing here can start a charge.

## Promo codes (spec 0032)

- **Tables** (migration `promo_codes`): `promo_codes` (label, code in capitals and unique forever, whole percent 1 to 90, `starts_at`, optional `ends_at`, optional `max_discount_piasters`, `first_booking_only`, scope `all`/`agencies`/`trips`, status `active`/`paused`/`archived`) and `promo_code_targets` (one agency or one trip per row). Admin only through RLS; never deleted; `private.guard_promo_codes` locks the code text once any booking carries it and the percent once one paid (`promo_code_locked`). Audited as `promo_code.*` and `promo_code_target.*`.
- **Booking snapshot**: `promo_code_id`, `promo_code`, `promo_percent`, `discount_piasters` (0 without a code) and `promo_customer_key`; `bookings_total_matches` is total = adults x adult + children x child - discount. `guard_bookings` lets those columns and the total change only on a CHECKOUT_HOLD while `leal.promo_change` names the booking (set by `api.checkout_apply_promo`, `api.checkout_remove_promo`, and `checkout_start_payment` for the key). A hold starts without a code. Applying or removing is audited as `booking_promo.updated`.
- **Discount**: `private.promo_discount`: the subtotal x percent, rounded down to a whole pound, then capped; `src/lib/promo/discount.ts` mirrors it for display. Refusals come from `private.promo_refusal` (an unknown and a paused code share `promo_invalid`).
- **One use per customer**: `private.promo_customer_key` folds the lead email (lower case, no "+tag", no dots and `gmail.com` for Gmail) and hashes it. Pay checks the code again and the key under an advisory lock on code + key; a use is a CONFIRMED, COMPLETED, or CUSTOMER_CANCELLED booking, a live hold that reached Pay, or one with a payment opened in the last 35 minutes. Refusals that depend on the email share `promo_not_eligible`; a code changed since it was applied answers `promo_changed` at Pay. Lock order: booking -> payment -> promo code -> departure.
- **Money**: XPay is asked for the discounted total in one line item. Leal pays the discount: `guard_settlements` sets gross = total + discount, so the agency is owed the full price. Refunds return what was captured.
- **Pages**: "Have a promo code?" in the checkout summary (`promo-code-field.tsx`; actions in `src/lib/bookings/promo-actions.ts` behind the checkout cookie, with `platform.promoRateLimit`); the booking page and the confirmation and ops emails show the code; Admin -> Promo codes (`/admin/promo-codes`) with uses from `api.admin_promo_code_usage()` (admins only; counted, never stored).

## Saved details and cancellation requests (spec 0019)

- **Saved checkout details** (migration `customer_requests`): `public.tourist_details` (one row per
  tourist account: full name, phone in E.164, nationality code), no grants, read and written only
  through `api.my_details()` and `api.save_my_details()` (security definer, the caller's own
  `auth.uid()` with a confirmed tourist email, `not_allowed` otherwise; the same name, phone, and
  nationality checks as checkout). `src/lib/tourists/details.ts` is the server door
  (`loadCheckoutAccount`, `loadMyDetails`, `saveMyDetails`). `payBooking` asks for the signed in
  account first: `applyCheckoutAccount` (`src/lib/bookings/account-details.ts`) replaces the posted
  email with the account email always, and the lead name and nationality with the saved ones when
  they exist, so a locked field edited in the browser changes nothing; the phone and other
  travellers' names stay the form's. After the booking's details save, the details are saved to the
  account (a failure is logged, the payment goes on). The checkout page renders the locked fields read
  only (the nationality as text with a hidden input). Settings "Your details" (`DetailsForm`,
  `saveDetails`) changes them. The account deletion purge removes the row with the user (foreign key
  cascade).
- **Cancellation requests**: `public.cancellation_requests` (reason: plain text of 1 to 500
  characters, no control characters but the line break and no bidi overrides or isolates,
  `private.has_hidden_characters`; `via` `link` (the email link, which works for anyone it was
  forwarded to), `browser` (the checkout cookie of the browser that booked), or `account`; PENDING,
  APPROVED, DECLINED, or CLOSED with `decided_at`; a decline note only when declined; one PENDING per
  booking by a unique partial index; at most `platform.cancellationRequestsPerBooking` = 3 per
  booking, enforced in SQL). Only admins read it through RLS; tourists see their own requests through
  the booking page loader, which already passed rule 9. Writers, both **service role only** so every
  request passes `requestCancellation` (`src/lib/bookings/cancellation-request-actions.ts`) and alerts
  the team: `api.request_cancellation_by_token(booking id, via, reason)` after `openBookingPage`
  opened the booking with the link or checkout cookie (a failed token counted), and
  `api.request_cancellation_by_account(user id, reference, reason)` after `touristBookingAccess`
  passed under the tourist's session (`touristUserId` reads the verified claims; the function checks
  `private.tourist_email_of(user)` against the booking's lead email again). Both go through
  `private.create_cancellation_request` (booking locked; CONFIRMED and before departure; the checks
  above; audit `booking.cancellation_requested` with the request id and via, never the reason).
  `api.admin_decline_cancellation_request` (admins, the booking locked first as the admin cancel
  does, a plain text note, audit `booking.cancellation_declined`). Confirming is the admin cancel with
  "The tourist": `api.admin_cancel_booking` (replaced in this migration with one change) counts a
  customer cancel from the open request's `created_at` (Terms 16.5: the time Leal receives the
  request), `refundPercent({ askedAt })` shows the same outcome, and the panel's reason starts as a
  neutral line, never the tourist's words (the booking's `cancellation_reason` is audited). The
  `bookings_close_cancellation_requests` trigger closes an open request in the same transaction
  (APPROVED for a customer cancel, CLOSED for an agency or Leal cancel or when the operations job
  completes the booking). Nothing on the booking changes until an admin cancels (rules 5 and 8
  untouched). After a new request: a `link` request sends the booking's lead email a notice
  (`cancellationRequestEmail` through `sendCancellationRequestNotice`, keyed
  `<request id>:cancellation_request_notice`, the booking link and support, never the reason; owner
  2026-12-10, since a forwarded link can ask); the team gets an ops alert email
  (`cancellation_requested`, the reference and the admin link only); PostHog gets
  `cancellation_request_sent` with `via`. Failures are logged and never undo the request. Pages: the booking page's "Cancel this booking"
  card (the refund that applies now, or the one the open request was asked under, the form, the
  pending or declined state, support), `/admin/bookings` "Open cancellation requests", the booking's
  "Cancellation requests" section (a caution on `link` requests, the decline form), and the
  settlements page's mark on bookings with an open request. The G3 wipe and the showcase erase include
  the new table; `tourist_details` goes with the auth users.
- **Seat counts** stay in `/api/trips/<id>/departures` (the picker's "Sold out" and travellers
  limit, and e2e's `expectSeats`); no customer page prints them since spec 0019.

## Customer reviews (spec 0022)

- **Tables** (migration `customer_reviews`): `public.reviews` (one per `COMPLETED` booking, unique
  `booking_id`; trip, agency, and `trip_month` (the departure month, Egypt time) copied from the
  booking; 1 to 5 stars; a comment of 10 to 1000 characters, plain text (`plain_request_text`,
  `has_hidden_characters`) without contact details (`private.has_contact_details`: links, `www.`, a
  domain with a common ending, an email, or 8 or more digits, Western or Arabic Indic, spaces and
  dashes ignored); `reviewer_name` from traveller 1 (`private.reviewer_name`: "Mona H.", one word as
  is); `locale`; `via` `link`, `browser`, or `account` (kept from the first writing); PUBLISHED or
  HIDDEN with the admin's reason), `public.review_replies` (one per review, the agency's), and
  `public.review_requests` (bookings whose one request email went out; a separate table so the
  bookings guard stays untouched). **No table grants and RLS on all three**: every read and write is
  an `api` function (security definer, `search_path = ''`).
- **The switch**: `site_settings.reviews_enabled` (default false; anon reads the column, admins
  update it through RLS and the guard; audited as `site_settings.updated` with old and new values).
  While off nothing is written, read, or emailed, the pages show no rating, and trip pages carry no
  markup. The owner turns it on after the G3 wipe (`docs/launch-checklist.md` §7).
- **Traveller writes** (rule 9 as amended): `saveReview` and `deleteReview`
  (`src/lib/reviews/actions.ts`) check access exactly as the booking page does (`openBookingPage`
  with the link and checkout cookies, failed checks counted, then `touristBookingAccess`) and call
  the service role only writers `api.save_review_by_token(booking, via, rating, comment)` /
  `api.save_review_by_account(user, reference, rating, comment)` (the account writer checks the
  proved email against the booking's lead email again) or the matching delete. One writer
  (`private.save_review`) locks the booking and decides: the switch, COMPLETED, the 90 day write
  window from departure, the 30 day edit window from the first posting, a hidden review final for
  the traveller (`review_hidden`), the text rules; a deleted review can be written again inside the
  90 days. Any access that opens the booking page may edit or delete inside the 30 days.
- **Agency replies**: `api.save_review_reply` / `api.delete_review_reply` under the agency login's
  session (`private.my_agency_id()`; its own agency's published reviews only; 1 to 1000 characters,
  the same text rules; a hidden reply cannot change). Agencies get no email: the portal dashboard
  shows "Reviews without your reply: N" and `/portal/reviews` lists the published reviews.
- **Admins**: `api.admin_reviews(filter, booking)`, `api.admin_hide_review(id, reason)`,
  `api.admin_restore_review(id)`, and the same pair for replies (`private.is_admin()`, aal2). The
  reason (1 to 300 characters) shows to the traveller on the booking page (or to the agency for a
  reply). `/admin/reviews` (switch, filters all, published, hidden, with a reply; a caution on `link`
  reviews) and the admin booking page's Review section.
- **Public reads**: `api.trip_ratings(ids)`, `api.ratings_of_agencies(ids)` (average to one decimal and
  count of published reviews; an agency's counts every trip of its, hidden trips too),
  `api.trip_reviews(trip, limit, offset)` and `api.reviews_of_agency(agency, limit, offset)` (newest
  first, with the published reply; the agency's names each trip and whether it is public). Pages:
  the trip page Reviews section and tab (10 at a time, "Show more reviews" through
  `loadMoreReviews`), the agency page's Rating row and 6 newest reviews, trip cards' "★ 4.7 (3)"
  (`TripGrid` reads the cards' ratings once), and the comparison's Rating row (never ranked, rule 2).
  The traveller's booking page card reads `api.review_for_booking` with the service role after the
  page opened the booking; My bookings marks completed bookings waiting for a review
  (`api.my_reviewable_bookings`).
- **The request email**: pg_cron `send-review-requests` (hourly at minute 40) runs
  `private.review_requests_tick()`, which does nothing while reviews are off and otherwise posts
  `/api/cron/review-requests` with the `CRON_SECRET` bearer; the URL is Vault's `reconcile_url` with
  its path swapped (no new secret). `runReviewRequests` (`src/lib/reviews/requests.ts`) emails each
  `api.due_review_requests` row (completed, inside 90 days, an email, details not erased, no review,
  never asked) in its language (`reviewRequestEmail`, the Arabic title where set, one button to the
  booking link at `#review`) under `<booking id>:review_request`, then
  `api.mark_review_request_sent`; email off marks nothing.
- **Notifications and audit**: a new review sends the team an ops alert (`review_posted`, the stars
  and the admin booking link, never the text or name; key `<review id>:review_posted`). PostHog:
  `review_posted`, `review_edited`, `review_deleted` (stars, via, locale), `review_hidden` and
  `review_reply_posted` (the review id as the distinct id, no person profile). Audit actions
  `review.created`, `review.edited`, `review.deleted`, `review.hidden`, `review.restored`,
  `review_reply.saved`, `review_reply.deleted`, `review_reply.hidden`, `review_reply.restored`, never
  with review or reply text. The G3 wipe and the showcase erase include the three tables; the
  showcase never seeds a review.

## Sign in from the confirmation email (spec 0020)

- **Link**: the confirmation email adds "Sign in and save my details" to
  `/<locale>/bookings/<reference>/sign-in?token=<expiry>.<mac>` (`src/lib/tourists/booking-link.ts`:
  HMAC-SHA256 of `account-link:v1:<booking id>:<lead email>:<expiry>` with `APP_HMAC_SECRET`; life
  `platform.touristSignIn.bookingLinkHours`, 1 hour). Not a Supabase magic link: those expire with
  the sign in code (`otp_expiry` 600 s).
- **Open route, page, and action** (security review 2026-12-10): the email's URL is
  `/bookings/<reference>/sign-in/open?token=…`, a route that moves a well shaped, unexpired token
  into the httpOnly cookie `[__Host-]leal_bsi_<reference>` (until the token's expiry) and redirects to
  the clean page, so the token stays out of the page address, history, and analytics.
  `checkBookingLink` (`src/lib/tourists/booking-link-check.ts`, token from the cookie only) checks
  the address's failed attempts first (`tsign:booking-link:<address hash>`,
  `platform.bookingLinkFailureLimit`), then the HMAC against the booking's id and lead email (and
  `confirmed_at`), counting each failure. The page runs it and **names the email the button signs in
  with** (login CSRF: a link someone sends you would sign you in to their account, and since spec
  0019 checkout books with the account's email), or says the device is signed in with another email.
  `BookingSignIn` has one button. `signInWithBookingLink` (`booking-link-actions.ts`) refuses a staff
  session and a session cookie whose claims cannot be read, runs the check again, refuses a device
  signed in with another email, records the use (`api.use_booking_sign_in_link`, migration
  `booking_sign_in_link`: `public.booking_link_uses`, primary key booking id and expiry, service role
  only, so a link works once; a used link counts as a failure), clears the cookie, and, unless the
  device is already signed in with that email, runs `prepareTouristSignIn` (shared with "Send code"
  in `send-code.ts`: staff and unmarked users get nothing; creates the tourist with the
  `tourist_email` pin) and `verifyOtp` **on the server's own Supabase client** (`@supabase/ssr` keeps
  the new session in memory for the rest of the request). Supabase's verify limit
  (`token_verifications`, per address) therefore counts the server's outgoing address for these
  sign ins, shared by all of them; fine at pilot volume. It then checks the claims (the prepared user,
  the tourist mark, the lead email) and saves the booking's details with `saveMyDetails(details,
  client)`: as at checkout, a saved name and nationality stay and the phone is the booking's. The
  browser goes to `/`. The rate limit table is not used as the once only mark because its windows are
  clock aligned.
- **Explore destinations** (`ExploreDestinations`, `ExploreDestinationsLink`): My bookings and
  Settings, when no row is labelled `confirmed` (confirmed and ahead).

## Custom trips (spec 0033)

- **Switch:** `site_settings.custom_trips` is `off` (start), `test`, or `on`, set on `/admin/home`. Off: every page
  is a 404 and every function refuses. Test: only the chosen agency receives requests. The portal shows its menu
  item, list, and "Places we work in" only when `api.agency_custom_trips_on()` says so.
- **Tables:** `custom_requests`, its places and receiving agencies, and `agency_destinations`. No direct reads: everything goes
  through `api.*` functions for signed in callers. An agency's function has no column that says who asked (rule 3).
- **Who receives:** agencies with a live trip in one of the places, or that added the place themselves, fixed
  when the request is sent. One open request per tourist, 3 new ones in 24 hours, open 7 days and at most
  until 2 days before the trip, extended once. Closing clears the children's ages.
- **App:** `src/lib/custom-trips/` (schemas, groups, queries, `actions.ts` for tourists, `agency-actions.ts`,
  `admin-actions.ts`, `page.ts` for who may open a page). Limits are in `platform.customTrips`, and
  `schemas.test.ts` fails when they differ from the migration.
- **End of a request:** pg_cron `custom-trips-tick` (hourly at minute 50, SQL only) closes requests past their time and
  deletes unbooked ones 10 days after closing. A deleted login takes its unbooked requests with it, by a trigger,
  also when it is removed outside the app. Cancel and extend name the request the page showed.
- **Contact rule:** checked when a request is sent (each own idea, and all of them read together), never in the table's
  CHECK: a CHECK runs again on every update, so a stricter rule would stop old requests from closing.
- **Offers (slice B, migration `custom_trip_offers`):** `custom_offers` holds one offer per agency and request.
  What the agency is still writing (`draft_answers`) stays apart from what was sent, so a customer never reads a
  draft. `custom_offer_media` holds 3 to 8 landscape photos in the offer's own folder (`trips/<offer id>/`), so a
  file can never become the photo of a public trip. Trips and offers share that folder space, so the trigger
  `trips_assign_id` gives every trip an agency creates a new id: with an offer's id it would own that folder too.
- **Sending** (`sendOffer`, then the server only `api.apply_custom_offer`): the server checks the answers, writes the
  page in both languages, and the database checks again what matters: the request is open and was received by this
  agency, the date, the places, the group size, the costs, the photos, the payout details. The total for the group is
  computed there and never sent by anyone. A send that changes nothing keeps its version, so "Updated" is always true.
- **The form** is the standard trip form (spec 0031) with `TripOptions.offer`: what the customer decided is answered and
  locked (`src/lib/custom-trips/offer-rules.ts`), stops may lie in several destinations, the price is per person or for
  the group. Both forms share `FormFrame`.
- **An agency never learns about other offers:** no offer, price, or count, and the closing time never depends on them
  (an extension stops 2 days before the earliest day the request allows). When a request ends it reads one word for
  10 days (`api.agency_custom_outcomes`).
- **Files:** a photo that leaves an offer, however it leaves, waits in `private.custom_media_trash`.
  `removeCustomOfferFiles` deletes what waits after a withdraw or a cancel; a file uploaded in the last 30 minutes stays
  for a later call (the media release hold). The hourly tick asks `/api/cron/custom-trips` (bearer `CRON_SECRET`) for
  the rest, only when a file waits.
- **Places:** a place counts for custom trips only while Leal lists stops there (`private.place_has_stops`), because an
  offer needs a stop in every place the request names.
- **Compare:** `/custom-trips` shows cards by newest or by total (`compare.ts`), and `?offer=<id>` opens one in a window
  over them, so Back closes it. What must be paid on the day stands beside the total, and the window lists where the
  offer differs from the request.
- **Book (slice C, migration `custom_trip_bookings`):** `bookCustomOffer` proves the signed in account, then the server only
  `api.custom_offer_checkout` writes a frozen copy of the version that was read: a trip with status `private`, its
  photos, one date with exactly this group's seats, and a normal hold. The email is the account's own. The same offer
  again opens the same checkout; another offer first settles and ends the running one (`endCheckout`).
- **Private trips** are never public and never edited: `private.guard_private_trips` refuses every role, the server
  included, unless one of the functions of this feature writes (`leal.custom_trip`). Agencies and admins do not find
  them in their trip lists; an admin's old trip or date link leads to the booking. Only a copy that nobody paid for is
  ever ended (`private.end_custom_trip`): its date is cancelled and its words emptied, the row stays for its booking.
- **One price for the group** (`group_price_piasters` on trips and bookings) leaves the prices per person null.
  `private.booking_subtotal` and `bookingSubtotal()` know both, so promo codes and settlements need nothing else.
- **Paying:** `api.apply_payment_result` turns the request `BOOKED` in the same transaction and only while it is `OPEN`;
  any other payment for that request is refunded. `finishCustomTrip` then deletes the offers; the tick does it again if that failed.
- **While a payment is open** (also after its hold ended) an offer is not changed or taken back during the hold, and a
  cancel, a new request, and an account deletion settle the payment with the provider first.
- **Order of locks:** the request's advisory lock, the dates of its copies, the request, the offer. A checkout takes its
  address lock first; confirming takes booking, payment, date, request.
- **Booked trips stay** for the traveler (`/bookings/<ref>?trip=1`), the agency (`/portal/custom-trips`, also while the
  switch is off), and the admin (`/admin/bookings/<ref>?trip=1`). A public review only says "Custom trip".
- **Emails (slice D, migration `custom_trip_emails`):** `src/lib/custom-trips/emails.ts` asks the database who is next
  (`api.custom_agency_email_next`, `api.custom_offers_email_next`), sends, and marks only what was accepted. An agency
  hears of a request at once, both languages in one email, while the day's cap (14 for all agencies together) has room;
  the rest comes in one summary per agency from 08:00 Egypt time. A traveler hears of new and changed offers at most
  every 3 hours for a request, 6 a day for everyone, of which changes alone may use half. A sent change is known by `custom_offers.emailed_version`. A booked
  one emails its agency with the booking's other emails (`bookings.agency_email_sent_at`, retried by the hourly
  recheck). A provider that fails ends the run; an address it refuses is skipped for a day (`email_refused_at`), so one bad
  address never holds back the others, and what was not sent gives its place in the cap back. Agency emails never name the traveler and only count their own ideas; the address is the agency's private
  contact email, else its login. The caps count only while Resend sends.
- **Daily email budget** (Resend free, 100): 30 sign in codes, 20 staff security, 20 custom trips, 30 left for bookings.
  `staff-mail.test.ts` fails when the caps add up to more.
- **Admin (slice D):** `/admin/custom-trips` lists every request, `/admin/custom-trips/<id>` shows what was asked, the
  agencies, and each sent offer as its traveler reads it (never a draft). Removing a request or an offer needs a reason,
  kept in the audit log only; an open checkout is settled with the provider first, and a paid one is never removed.
- **Ways in:** home, the end of the trips list (also under an empty search), and the account menu, only while the switch
  is `on` (`customTripsOpen()`, no cookie, so cached pages stay cached; the switch revalidates them).
- **Events:** `custom_request_sent`, `custom_offer_opened`, `custom_offer_booked`: counts, never words, prices, or ids of a request.

## Support links and analytics (position 12, spec 0010)

- **Support (brief §22)**: one helper, `whatsAppSupportUrl` (`src/lib/bookings/support.ts`), our
  `NEXT_PUBLIC_SUPPORT_WHATSAPP` only, never an agency contact. `SupportLink` (the anchor) and
  `SupportLine` (booking reference message) in `src/components/checkout/support-line.tsx`, on checkout,
  the return page, and every booking page state (cancelled states are the cancellation page until
  position 10); booking emails carry the same link. The trip page's message names the trip title and
  its public address (`tripPageAddress`), text only in the admin preview. No number: "coming soon".
- **Events (brief §38)**, all through the typed door (`track` in the browser, `captureServerEvent` on
  the server), never with personal data: `homepage_viewed`, `trip_viewed`, `agency_viewed`,
  `compare_started`, `compare_viewed`, `checkout_started`, `checkout_abandoned`, `payment_attempted`
  (browser); `payment_succeeded`, `booking_confirmed`, `cancellation_requested` (server); plus
  `search_submitted` and `filters_applied` (spec 0005). The inventory with call sites is spec 0010.
- **Abandonment** is the PostHog funnel `checkout_started` then no `payment_attempted` for the same
  visitor. `checkout_abandoned` fires only while the tab is open (expired on screen, or cancelled), so
  it undercounts by design.
- **Proof in e2e**: the e2e build uses the fake token `phc_e2e_local_only` (which also turns off
  PostHog's bot filter, the only place it is off) and sends `/ingest` to a local sink
  (`LEAL_E2E_INGEST`, `e2e/support/ingest-sink.mjs`, a second Playwright web server); tests read it
  through `e2e/support/analytics.ts`, matching on the visitor's distinct id. No PostHog host there, so
  server events stay off in e2e and are covered by unit tests.

## Caching and CPU (owner 2026-12-17)

Vercel Hobby allows 4 hours of function CPU a month. Background work stays well under 1 hour and CPU
is spent only for real traffic:

- **Jobs call the app only with work.** `reconcile_tick` posts hourly only when
  `private.recheck_has_work()` is true; `fx_refresh_tick` only once the stored
  `source_next_update_at` has passed (the feed updates daily); `review_requests_tick` only when
  `api.due_review_requests(1)` returns a row (migration `background_jobs_only_with_work`, pgTAP 182).
- **Customer pages are cached.** The public layout sets `revalidate = 3600`; pages that read no
  cookies and no search text (home, trip pages, destinations, about, contact, terms, privacy) are
  served from Vercel's cache: built at deploy (trip pages on their first visit,
  `generateStaticParams` returns `[]`), rebuilt at most hourly. CI's build check has no database:
  discovery reads return nothing there (`buildWithoutDatabase`, never on Vercel). Staff actions call
  `revalidatePublicPages()` (`src/lib/cache/public-pages.ts`: every `/[locale]` page and the
  sitemap) so a change shows at once. Listings with filters, agency and destination pages (price
  filter by currency), compare, checkout, booking, and account pages stay per request.
- **Per-visitor bits are drawn in the browser.** The header's account control reads the Supabase
  session cookie's claims unverified, only to pick the control (`src/lib/auth/session-cookie.ts`);
  every page and action behind it checks the session on the server. Currency estimates use the
  fresh rates the page carries and the `leal_currency` cookie (no longer httpOnly: a display
  preference) through `src/components/fx/display-currency.tsx`. Server and first render show EGP
  only and "Sign in"; the browser corrects them after hydration.
- **The proxy skips Supabase without an auth cookie** (`sb-*`), so bots and signed out visitors cost
  only locale routing.
- **Server traces are sampled** (`serverTracesSampler` in `sentry.shared.ts`): webhooks, checkout,
  bookings, payments, and jobs always; pages at 5%; HEAD requests never.

## Search visibility (position 15, spec 0018)

- **Structured data (JSON-LD)**: pure builders in `src/lib/seo/json-ld.ts` (`homeJsonLd`,
  `tripJsonLd`, `breadcrumbJsonLd`, `agencyJsonLd`), rendered by `<JsonLd>`
  (`src/components/seo/json-ld.tsx`), the only place raw HTML is allowed (lint:
  `dangerouslySetInnerHTML` is refused elsewhere). `serializeJsonLd` escapes every `<` (rule 11).
  Each page builds its block in the page component from the same read it renders (the trip page's
  `loadPublicTrip` and `publicTripDepartures`), never in `generateMetadata`, so the offer price is the
  shown price (rule 2). Every URL is built on `siteUrl()` (`leal.world` on production).
- **What each page carries**: home: Leal's `Organization` (`#organization`, the 180 px app icon, `sameAs`
  from `brand.sameAs`, empty today) and `WebSite`; trip: a `Product` and `TouristTrip` with an `Offer`
  (EGP, two decimals from piasters, `InStock` when a bookable departure has a seat, seller Leal,
  provider the agency) only when the trip has a price and no mandatory extra cost, else `TouristTrip`
  alone with no price; a `VideoObject` per video with a poster; the visible breadcrumb; destination:
  its breadcrumb; agency: its breadcrumb (now visible too, in `DetailHero`) and an `Organization`
  with name, alternate name, URL, logo, description (the meta description's text), and founding
  year, never contacts, address, staff, or verification records (rule 3; builder inputs are narrow
  picks). Ratings: only `aggregateRating` on a trip with an offer, from its published reviews while
  reviews are on (spec 0022 AC-9); no `review` nodes, no agency ratings. Hidden trips are the 404,
  which has no block.
- **Arabic text**: migration `arabic_content` adds optional `trips.title_ar`, `summary_ar`,
  `description_ar` and `destinations.name_ar` (unique), null or non blank, the English limits; anon
  reads them (column grants), admins write them (existing guards). `title_ar` joins the trip audit
  column list and `name_ar` the destination's (`destination.renamed`). `tripText` and
  `destinationName` (`src/lib/discovery/localized.ts`) return `{ text, lang }` per field: the Arabic
  form on `/ar` when set, else English, and each block carries that `lang` with `dir="auto"` (the
  agencies filter's `<option>` gets `lang` only: the select sets the direction). An Arabic field, when
  set, needs a letter and refuses direction override and isolate characters (`hasVisibleLetters` in
  `src/lib/trips/schemas.ts`). Used by
  the trip page (h1, breadcrumb, summary, description, gallery alt, support message), cards, related
  trips, home tiles, listing chips, footer, destination pages, the agencies filter, compare, `/ar`
  metadata, and JSON-LD. Checkout, booking pages, emails, the portal, and admin lists stay English;
  so do itinerary, inclusions, pickup, and extra cost labels. The compare bar keeps the English title
  it stores in the browser (follow up).
- **IndexNow** (`src/lib/seo/indexnow.ts`, the only reader of `INDEXNOW_KEY`, lint enforced): the key
  (8 to 128 letters, digits, hyphens) is served at `/indexnow-key.txt` (a route handler outside the
  i18n proxy; 404 without a valid key) and named in `keyLocation`. `pingIndexNow(paths)` sends one POST
  to `https://api.indexnow.org/indexnow` through Next's `after()`, only on a production deployment
  (`VERCEL_ENV` or, on Hostinger, `DEPLOY_ENV`) with a valid key, with both language URLs on `siteUrl()`, a 5 second timeout, and
  a key free warning on any failure; it never throws into the action. Callers: `setTripStatus` (trip,
  destination, and agency pages), `updateTrip` when the saved trip is published (same pages), and
  `setAgencyDisabled` when the state changes (agency page and its published trips); a published trip
  moved to another destination also names the old destination page. The slugs come back from the
  write itself (`.select(...)`). A `setTripStatus` call with the status the trip already has pings
  again: accepted, every URL was already public. Since 2026-12-22 (SEO and GEO plan): `pingTripPagesById` and
  `pingAgencyPageById` (`src/lib/seo/indexnow-pages.ts`) also announce date and price changes, trip and
  agency media changes, and agency name, title, profile, and logo edits, after reading the page's slugs
  with the caller's session (production only; a draft trip or a disabled agency is not announced). The
  sitemap's trip dates come from `api.trip_last_changes` (the trip, its dates, its newest photo).
- **Raw HTML** (rule 11): only `src/components/seo/json-ld.tsx` may use `dangerouslySetInnerHTML`
  (lint: the JSX attribute, the same object key, `innerHTML`/`outerHTML` writes, and
  `insertAdjacentHTML`, in every lint block); it writes `serializeJsonLd`, which escapes every `<`.
  Trip pages with an offer also carry a minimal Leal `Organization` node so the offer's `seller`
  reference resolves.
- **Share image** (follow up 2026-12-07): a page with no photo of its own shares `/share-image.png`
  (drawn at build time by `src/app/share-image.png/route.tsx`; outside the i18n proxy), through
  `previewImage` in `src/lib/seo/share-image.ts`, used by `pageMetadata` and `tripMetadata`; every
  page also sends a `summary_large_image` Twitter card. Not an `opengraph-image` file: file based
  metadata would override the trip cover and other page photos.
- **Plan and owner steps**: `docs/seo-plan.md` (Search Console, Bing, Ahrefs Free, the
  `jawla-coral.vercel.app` redirect, `INDEXNOW_KEY`, keyword list, guide plan, measurement).
