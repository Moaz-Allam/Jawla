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

Local development runs Supabase in Docker via the Supabase CLI. Hosting: Vercel (staging from `main`,
preview per PR) + Supabase cloud. Timezone for departures: `Africa/Cairo` unless a spec says otherwise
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
| Service-role client (`src/lib/supabase/admin.ts`) | Bypasses RLS | Server-only; only where a spec justifies it (payment callbacks, hold expiry job) |
| Payment provider callbacks | No until verified | Signature/HMAC verified, idempotent, before any state change |
| Supabase Storage | Per bucket | Public bucket: published trip/agency media only. Private bucket: verification documents, admin-only |
| Agency/admin-entered content | No | Rendered escaped |

## Single doors (rule 4)

| System | Module | Status |
|---|---|---|
| Payment provider (EGP) | `src/lib/payments/` (adapter interface + XPay impl; fake provider for tests) | **XPay** (owner 2026-10-09; test mode first, Individual track live); Paymob possible later behind the same adapter |
| Supabase service role | `src/lib/supabase/admin.ts` | Position 00 |
| Email provider | `src/lib/email/` | Resend |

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

- **Holds and concurrency** (rule 1): TBD at position 04. Expiry mechanism (lazy on read vs scheduled
  job) decided in that spec.
- **Hold abuse** (fake sell-outs by repeatedly holding seats): Turnstile + rate limit on
  start-checkout, max seats per hold; store for the limiter per Q23. TBD at 04.
- **Hold expiry vs late payment**: payment confirmed after hold expired (Q13). TBD at 05.
- **Payment adapter + fallback**: TBD at 05.
- **Tourist booking access**: TBD at 10 (Q7).
- **Media pipeline**: decided at 02 (spec 0003, Q11 resolved); see "Trips and media" below.
- **Audit logging** (rule 7): pattern set at 01, applied by every later position (see below).

## Staff auth and roles (position 01, spec 0002)

- **Who is staff:** `public.staff_members` (one row per login: `role` admin|agency, `agency_id`, access
  state, `must_change_password`). Tourists never log in. Public sign up is off; logins are created
  only by admins (admin API) or `npm run admin:create`.
- **Authorization lives in the database.** Private schema helpers, `security definer` with an empty
  `search_path`, callable by `authenticated` only: `private.current_staff()` (the caller's row, only
  while the user and their agency are active **and the "must change password" mark is cleared**),
  `is_admin()`, `my_agency_id()`, `my_user_id()`. Every policy is `to authenticated` and wraps
  helpers in `(select ...)`. Later positions write policies like
  `using ((select private.is_admin()) or agency_id = (select private.my_agency_id()))`, so a user
  still on a temporary password gets nothing. The one exception is `staff_members` select, which
  uses `private.my_login_id()` (from `current_login()`, active but mark ignored) so the user can
  read their own row and reach the password page. Never read `user_metadata` or JWT claims for
  authorization. **Revoke PUBLIC execute on every new function explicitly** (`revoke all on function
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
- **Routes:** `src/app/[locale]/(staff)/` (login, staff router, access disabled, account/password,
  portal, admin). Admin is English only: `proxy.ts` redirects `/ar/admin/*` → `/admin/*` and never
  auto detects Arabic there. Staff pages are `noindex` and never session recorded.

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
  active), the slug lock, pinned publish times, the transition list, the media limits (12 photos,
  2 videos), and "a published trip keeps a photo". Media inserts and deletes lock the parent trip row
  (`for update`), which serializes uploads with each other and with publishing (pgTAP `023` races two
  sessions).
- **Guards read Storage's own table** `storage.objects` (bucket, name, `metadata->>'mimetype'`,
  `metadata->>'size'`) to accept a media row only when its file exists in that trip's folder with the
  right type and size. They are `security definer` owned by `postgres` (which bypasses RLS), so they
  work for an admin session. This couples the schema to Storage internals; a Storage change to that
  table would break uploads, and pgTAP `021` would catch it.
- **Media pipeline:** one public bucket `media` (25 MiB, JPEG/PNG/WebP/MP4 only; admins upload, list,
  replace, delete; anyone fetches by URL; paths are random uuids, never reused). The admin's browser
  shrinks photos to 2400px JPEG (drops location data) and reads MP4s (60 s max, poster frame) before
  upload; `prepareMediaUpload` → browser upload with the admin's session → `addTripMedia` (the guard
  verifies the file; on refusal the action removes it). Deletes remove the row first (audited), then
  the files. Next.js resizes photos for each screen (`images.remotePatterns` limited to the bucket's
  public path, 31 day cache, `dangerouslyAllowLocalIP` only for a local Supabase). Videos load nothing
  until played. Supabase's CDN keeps files up to a year and Next.js resized copies 31 days, so a
  deleted file is not removed from caches at once. Admins upload only into `trips/<uuid>/` or
  `agencies/<uuid>/` and can't replace a stored file (the guards check type and size at
  registration only). Videos are stored as uploaded, so an MP4's own metadata (for example where
  it was filmed) stays in the public file; ask admins to export clean H.264 files.
- **Audit:** `audit_row_change` gained one generic rule: a change to an audited `status` column is
  recorded as `<entity>.<lower(new status)>` (`trip.published`, `trip.unpublished`), inherited by
  bookings and payments later. Contacts are audited by `updated_at` only (never values). The audit page
  names each subject (trip title, parent trip title for media, destination, agency for contacts; a
  deleted draft's title comes from its own entries) and shows piasters as EGP.
- **Public trip page** `/[locale]/trips/[slug]` renders on every request (`connection()`), so an
  unpublish is a 404 at once; unknown, draft, unpublished, and hidden trips all render the same
  localized 404. Metadata: title, description = summary, canonical, `en`/`ar`/`x-default`
  alternates, Open Graph image = cover at 1200px; `metadataBase` from `VERCEL_PROJECT_PRODUCTION_URL`
  (`src/lib/site.ts`). Trip pages are indexable; staff pages stay `noindex`.

## Departures and live seats (position 03, spec 0004 slice 03)

- **Table:** `departures` (trip, `departs_at` instant, `allocated_seats` 0 to 500, `scheduled` → `cancelled` final). Never deleted, except with a never published draft trip (cascade). Admins write through RLS and `private.guard_departures`: future times only, no duplicate time per trip among scheduled ones, date or time change and cancel only with zero confirmed and zero held seats, seats never below confirmed + held (`allocation_below_floor`, rule 1), nothing changes once departed. Trips gain an optional child price and child age (set together, child price ≤ adult price).
- **Seats are never stored.** `private.departure_seat_counts(departure)` returns allocated, confirmed, held, available; slice 03 ships it with zero bookings, slice 04 replaces it with the real count from bookings. Seat changes are UPDATEs that hold the departure's row lock; hold creation (04) takes the same lock.
- **Cairo time (Q16).** Admins enter a Cairo date and time; `private.cairo_instant` turns them into an instant in Postgres and refuses local times a daylight saving change skips or repeats (`invalid_local_time`). Every page formats departures with `timeZone: "Africa/Cairo"` (`src/lib/departures/time.ts`) and labels them "Egypt time".
- **The `api` schema** (owner decision 2026-10-09): security definer functions that the API may call live in a separate exposed schema `api`, so `public` keeps no definer function (pgTAP 010) and `private` stays unexposed. `api` holds functions only; pgTAP `005` lists every `api` function with exactly the roles that may execute it. Server code calls them with `supabase.schema("api").rpc(...)`. Every Supabase project must expose `api` (local `config.toml`, the cloud dashboard's API settings, `jawla-staging` at G3); `npm run db:types` generates both schemas.
- **Reads:** `api.trip_departures(trip, cutoff)` (anon): scheduled departures of a visible trip after now + the 24 hour sales cutoff, with available seats only. `api.admin_trip_departures(trip)` (admins, else no rows): every departure with all counts and a `departed` flag from the database clock. Admin writes go through `public.create_departures` (several dates, all or nothing) and `public.update_departure`, both security invoker so RLS and the guard apply.
- **Refusal details:** guards put JSON in the error detail when the message needs a value (`{"date": ...}`, `{"floor": n}`); `dbError()` in `src/lib/db/errors.ts` returns the code and that detail.
- **Public page:** the Dates section (`DeparturePicker`) reads seats on every page load and fetches `GET /api/trips/<id>/departures` (no store) again on select, traveler change, and tab focus. Totals there are display only; the hold (04) recomputes everything in the database.
- **Audit:** `departure.created`, `departure.updated` (time or seats, the brief's "inventory changed"), `departure.cancelled`; the audit page names a departure by its trip title and Cairo time.
