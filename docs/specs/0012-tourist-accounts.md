# 0012. Tourist accounts: passwordless sign in and My bookings

**Date**: 2026-11-30
**Status**: Accepted (merged 2026-12-06, PR #33; accepted by the owner 2026-11-30)

> Amended by [spec 0016](0016-account-menu-settings-currency-window.md) (2026-12-06): sign in moved to `/sign-in`, sign out to the header's account menu (AC-12, AC-13); My bookings lost its "Signed in as" card.
>
> Amended by [spec 0021](0021-sign-in-email-code-only.md) (2026-12-11): the sign in email carries the code only (login CSRF, spec 0020 security review); `/bookings/sign-in` only points to the code (AC-4, AC-6).
>
> Amended by [spec 0029](0029-saved-cards-and-password-sign-in.md) (2026-12-23): an optional password as a second way in; `private.tourist_email()` checks its mark.

## Summary

Tourists can now sign in with only their email: we send an 8 digit code and a one tap link, and once
signed in they see **My bookings**, every booking made with that email, including ones made before
the account existed. Booking stays guest first: nobody signs up before or during checkout, and the
booking link and cookies from spec 0004 keep working unchanged. Tourist logins live apart from staff
logins, can never reach `/admin` or `/portal`, and the database itself decides which bookings a tourist
may see. Staff sessions now also need a password sign in, so an emailed code can never open a staff
area. This is an owner addition beyond brief §40 (approved 2026-11-29), built as position 14 after
gate G2 and before position 13.

## Context

Today a tourist reaches a booking only through the link in the confirmation email (spec 0004 AC-28,
rule 9). Someone who loses that email, or books several trips, has no place to see them all. The owner
asked for an optional account, kept small: sign in, sign out, a list, the existing booking page, and the
WhatsApp support link. Profiles, saved travelers, wishlists, and reviews stay out (brief §40; reviews
are P2 and get their own spec later). Self service cancel stays in position 10.

The project already runs Supabase Auth for staff (spec 0002): one `auth.users` table, roles in
`staff_members`, public sign up switched off (spec 0002 AC-3), and admins need an `aal2` session (spec
0011). Tourists share that same Auth, so the split between tourist and staff sessions must be explicit,
in the app and in the database. Supabase lets anyone ask it, with the publishable key, to email a sign
in code to any existing user, staff included; nothing today checks how a staff session was made, so
whoever reads a staff inbox could open the portal without the password. This spec closes that too
(AC-17), together with the "Require current password" setting the owner turns on after merge (security
review M1, build record).

Sign in by email code is an obvious target for abuse: sending codes to strangers, guessing codes, and
probing which emails have accounts or bookings. The project already has Turnstile and a Postgres rate
limit table (spec 0004 AC-11, AC-12). The launch date has passed and a new one is owed; the owner chose
to ship this with the launch (after G2, before 13), so it gets its own fresh security review.

## Requirements

**User stories**:
- As a tourist who booked, I want to sign in with just my email so I can see all my bookings without
  hunting for old emails.
- As a tourist, I want to book without any account, exactly as today.
- As the owner, I want tourist logins kept apart from staff logins and abuse kept cheap to stop.

**Acceptance criteria**:

- **AC-0** (proved first, before any other task, like spec 0011 AC-0): against local Supabase with
  sign up off and `otp_length = 8`, a test shows and records: `auth.admin.createUser({ email,
  email_confirm: false, app_metadata: { account: "tourist" } })` creates the user;
  `auth.admin.generateLink({ type: "magiclink", email })` returns `properties.email_otp` (8 digits),
  `properties.hashed_token`, and `properties.verification_type`, and sends no email, both for a new
  unconfirmed user and for a confirmed user signing in again; a browser `verifyOtp({ email, token,
  type: "email" })` with the code, and `verifyOtp({ token_hash, type })` with the link (the `type` that
  works is recorded and used in AC-6), each create a session, set `email_confirmed_at` on first use,
  and work once; asking for a second code makes clear whether the first still works (recorded); a code
  older than 600 seconds is refused; which `auth.users` column records the last code sent (for AC-14);
  the session's `amr` claim for a code session and for a password session (for AC-17), kept after a
  refresh; a browser `signInWithOtp` for an unknown email returns `signup_disabled` and creates no user;
  a migration owned function can delete an `auth.users` row. If any of these behave differently, stop
  and ask before building.
- **AC-1**: Checkout, payment, the booking link (`/bookings/<reference>/open?token=`), the view and
  checkout cookies, and every spec 0004 flow work as before, with or without a tourist session; the only
  change to them is the confirmation email line of AC-13 (amends spec 0004 AC-29). Nothing asks the
  tourist to sign in before or during checkout, and checkout reads nothing from a tourist session.
- **AC-2**: `/bookings` (English) and `/ar/bookings` (Arabic, right to left) show, when signed out, an
  email field and "Send code" with a managed Turnstile check. After sending, the same page shows an
  8 digit code field (`inputmode="numeric"`, `autocomplete="one-time-code"`; Arabic Indic digits and
  spaces are turned into plain digits before checking), the email it was sent to, "Use a different
  email", and "Send a new code". The answer is always the same, whatever the email: "If this email can
  be used, we sent a code. It works for 10 minutes." A badly formed email gets `invalid_email` ("Enter a
  valid email address."). The page is `noindex`.
- **AC-3**: `requestTouristCode` checks Turnstile (action `tourist_sign_in`, same hostname checks as
  `reserve`; failure `bot_check_failed`), normalizes the email (trim, lowercase, at most 254 characters,
  one `@`, Zod email), and applies the request limits and the global cap (AC-9, AC-9b). It then answers the AC-2 message exactly
  1.5 seconds after the request began (`platform.touristSignIn.answerMs`) and does the rest in Next.js
  `after()`, so the answer and its timing never depend on the email. The `after()` work, with the
  service role through `src/lib/supabase/admin.ts`: if `staff_members` has that email, send nothing;
  else create the user marked `app_metadata.account = "tourist"` with `user_metadata.locale` (an "email
  exists" answer is fine), call `generateLink`, and send the email only when the returned user carries
  the tourist mark. An auth user with neither a staff row nor the mark (for example a removed staff
  login) gets nothing; they can ask support. Failures in `after()` go to Sentry without the email.
- **AC-4**: The sign in email goes through `src/lib/email/` (Resend REST, rule 4) from `EMAIL_FROM`, in
  the page's language (English, or Arabic right to left), HTML and plain text, all text escaped (rule
  11), with strings under `touristSignInEmail` in `messages/*.json`: subject "Your Leal sign in code"
  (Arabic from the messages file), the 8 digit code, a "Sign in" button to
  `/<locale>/bookings/sign-in?token=<hashed_token>`, "This code and link work for 10 minutes and only
  once", and "If you did not ask for this, ignore this email." Idempotency key
  `tourist-sign-in:<user id>:<first 16 hex of sha256(hashed_token)>`. The local email outbox stores this
  kind (`tourist_sign_in`) so end to end tests can read the code. Without Resend settings on a
  deployment it is skipped with a Sentry warning (as spec 0004 AC-35).
- **AC-5**: A correct code signs the tourist in through the browser Supabase client (`verifyOtp`, so
  Supabase's own per address limit applies to the real visitor, and `@supabase/ssr` sets the cookies);
  then the server action `confirmTouristSession` checks the session's claims carry
  `app_metadata.account = "tourist"`, signs out any other session at once (answer `invalid_code`), and
  the page shows the list. A wrong, used, or expired code shows `invalid_code` ("That code is wrong or
  has expired. Request a new one.") and the field stays. The sign in form is never shown to a staff
  session (AC-10), so a staff session is not replaced by accident.
- **AC-6**: The email link opens `/<locale>/bookings/sign-in?token=…`, a `noindex` page with
  `Referrer-Policy: no-referrer` that shows one "Sign in" button; only pressing it uses the token
  (browser `verifyOtp` with the token hash and the AC-0 type, then `confirmTouristSession`), so mail
  scanners that open links cannot spend it. Success goes to `/<locale>/bookings`; failure shows "This
  link has expired or was already used." with a link back to `/bookings`. The `token` value is stripped
  from PostHog and Sentry URLs by the existing spec 0004 rule (same parameter name); Vercel request logs
  keep it, accepted because it works once and for 10 minutes. References are `BK-` plus 6 characters, so
  `sign-in` never collides with a booking reference.
- **AC-7**: Signed in, `/bookings` shows "Signed in as <email>" (from `api.my_tourist_email()`, the same
  confirmed email the list matches on), "Sign out", the WhatsApp support link (spec 0010), and the
  bookings whose `lead_email` equals that email, in states `CONFIRMED`, `COMPLETED`,
  `CUSTOMER_CANCELLED`, `AGENCY_CANCELLED`, or `ADMIN_CANCELLED` (holds, pending payments, and expired
  reservations are left out). Upcoming confirmed bookings (departure snapshot after now) come first,
  soonest first; then all others, latest departure first; at most 100. Each row: trip name (live trip
  title, the Arabic title on `/ar` when set), agency name (live), departure date and time from the
  booking's snapshot in Egypt time, adults and children, the booking's total snapshot in EGP, and the
  status label below. Each row links to `/<locale>/bookings/<reference>`. Empty: "No bookings for this
  email yet. Bookings made with <email> show up here." Bookings made before the account existed show
  too.

  | Booking state | Latest refund (by `created_at`) | Label |
  |---|---|---|
  | `CONFIRMED`, departure ahead | any or none | Confirmed |
  | `CONFIRMED`, departure passed, or `COMPLETED` | none | Completed |
  | any cancelled state | none | Cancelled |
  | any state | `REFUND_PENDING` | Cancelled · Refund on its way |
  | any state | `REFUNDED` | Cancelled · Refunded |

  (A `CONFIRMED` booking refunded outside the app shows its refund label; the admin fixes it, spec 0009
  AC-3.)
- **AC-8**: The booking page `/bookings/<reference>` also opens for a signed in tourist when
  `api.my_booking_access(reference)` is true under the tourist's own session; it is true only for the
  AC-7 states and match, so a tourist gets the 404 page for holds, pending payments, and expired
  reservations. This access is view only, like the view cookie: it never allows saving details, paying,
  or cancelling, and shows exactly the existing page (no email, phone, or nationality). Without access
  the page behaves as today. A tourist session that fails this check does not count toward the failed
  token limit. Rule 9 in `context/project-overview.md` §4 gains this path (owner, 2026-11-30).
- **AC-9**: Code request limits through `api.consume_rate_limit` with keys that hold no plain address or
  email (`client hash` from spec 0004; `email hash` = `HMAC-SHA256(APP_HMAC_SECRET, "tourist-email:v1:" +
  normalized email)` hex): 5 per 10 minutes per address (`tsign:ip:<hash>`) and 3 per 10 minutes per
  email (`tsign:email:<hash>`), from `platform.touristSignIn`. Over a limit: `rate_limited`, "Too many
  attempts. Please try again in N minutes." (this answer is not padded, since it depends only on the
  caller's own attempts), and a Sentry warning without the email. Code and link checks run in the
  browser against Supabase's own per address limit (`token_verifications`, cloud default kept); with an
  8 digit code that expires in 10 minutes, guessing is impractical. Accepted: someone can spend a
  victim's per email request limit and delay their sign in by up to 10 minutes.
- **AC-9b** (owner, 2026-12-06, from security review M2): past the AC-9 limits, a global cap on code
  requests for everyone together, from `platform.touristSignIn.cap`: 20 per clock hour
  (`tsign:global:hour`), then 30 per UTC day (`tsign:global:day`; 50 until spec 0033), checked in that order so requests the
  hour refuses never spend the day. Over either cap: `busy`, "Too many sign in requests right now.
  Please try again later. The link in your booking email still opens your booking." (the same answer
  for every email, so it says nothing about any one; not padded) and a Sentry error. From the 15th
  request in a day (`warnAt`, read without counting again) a Sentry warning, which leaves the team
  about an hour before the daily cap. The numbers fit Resend's free plan (100 emails a day for all of
  Leal's mail), so booking emails keep 30 of it beside the staff and custom trips caps; with a paid plan the owner raises them.
  Accepted: a bot that beats Turnstile can keep sign in `busy` for everyone until the window ends;
  booking emails and their links still work, and sign in is optional.
- **AC-10**: Tourist sessions never reach staff areas, and staff sessions never use the tourist pages. A
  session whose claims carry `app_metadata.account = "tourist"` that opens `/admin`, `/portal`,
  `/staff`, `/account/two-step`, or `/access-disabled` (any locale) goes to `/<locale>/bookings`. Any
  session of a user with a staff row (active or not, any assurance level) that opens `/bookings` or
  `/bookings/sign-in` goes to `/<locale>/staff`, which already routes to the role home, two step setup,
  or access disabled. `/bookings/<reference>` is unchanged for staff (cookie or token only). In the
  database `private.current_staff()` returns nothing without a staff row, so every staff policy and
  `api` function refuses a tourist; pgTAP proves it for every table and staff function.
- **AC-11**: The database refuses mixing roles: inserting a `staff_members` row for an auth user marked
  tourist raises `tourist_account`; staff creation in the app and `npm run admin:create` show "This
  email already has a tourist account." Staff emails never get a tourist account (AC-3).
- **AC-12**: "Sign out" (`signOutTourist`) ends the tourist session only (it refuses a staff session)
  and returns to `/<locale>/bookings`. Sessions use Supabase defaults, refreshed in `proxy.ts` as today.
- **AC-13**: Entry points, English and Arabic: "My bookings" in the public header and the phone menu
  (every public page); "See all your bookings" on the booking page; one line with a link to
  `/<locale>/bookings` in the confirmation email ("See all your bookings any time: sign in with this
  email at …").
- **AC-14**: Every day pg_cron runs `private.purge_unconfirmed_tourists()`, deleting auth users marked
  tourist whose email was never confirmed and whose creation and last code sent (the AC-0 column) are
  both more than 24 hours ago, so nobody is deleted mid sign in. Each run writes one `audit_log` entry
  (`tourist.purged_unconfirmed`, actor `system`, new value the count, no emails; rule 7). Confirmed
  tourist accounts are kept; there is no self service delete (the privacy page says to ask support on
  WhatsApp, and the owner deletes in the Supabase dashboard; bookings stay).
- **AC-15**: Analytics through `src/lib/observability/analytics.ts` with no personal data (rule 3):
  `tourist_code_requested` (locale), `tourist_signed_in` (method `code` or `link`),
  `my_bookings_viewed` (count bucket `0`, `1`, `2-5`, `6+`), `tourist_signed_out`. No `identify`, no
  email, no user id, no booking reference. The email and code fields are masked in session replay. The
  tourist actions catch their own errors and report them without their inputs; a unit test checks a
  failed `requestTouristCode` sends Sentry no email.
- **AC-16**: At gate G3 tourist accounts are kept (owner, 2026-11-30); the wiped test bookings simply
  stop showing, since lists match by email. The G3 checklist says so.
- **AC-17**: Staff need a password sign in. `private.current_staff()` returns the row only when the
  caller's `amr` claim includes the `password` method (as recorded in AC-0), on top of the existing
  checks and spec 0011's `aal2` for admins; the app's staff session helper (`src/lib/auth/`) applies the
  same check from `getClaims()`. A code or link session for a staff email (made by calling Supabase
  directly) therefore gets no staff data and sees access disabled. The pgTAP claims helper sets `amr`
  with `password`; new cases cover a staff JWT with only `otp` and with no `amr`. If staff email
  password recovery is ever added, it must account for this rule.

## Options considered

### Option 1: Server issued code, sent through our email door, read through definer functions

Our server creates the tourist user and gets the code from Supabase Auth's admin `generateLink`, sends
it through `src/lib/email/`, the browser checks the code with Supabase, and the database answers "which
bookings are mine" with `security definer` functions run under the tourist's session.

**Pros**:
- Sign up stays off (spec 0002 AC-3); only our server, behind Turnstile and our limits, creates users.
- Emails in both languages from `messages/*.json`, escaped and idempotent, like every booking email.
- Functions return only list columns; no new table grants, nothing extra reachable with the
  publishable key.

**Cons**:
- A user is created on every request for a new email, so unconfirmed users need a purge (AC-14).
- Relies on `generateLink` behaviour proved in AC-0.

### Option 2: Supabase sends the email (SMTP template), RLS policies on booking tables

Turn sign up on for codes, let Supabase send its template through Resend SMTP, and add tourist RLS
policies on bookings, travelers, payments, and refunds.

**Pros**:
- Less server code; Supabase owns the email.

**Cons**:
- Sign up on would let anyone create users straight from the browser, bypassing Turnstile.
- Arabic would need Go template branches kept in the dashboard and `config.toml` by hand.
- Tourists could select every column (phone, nationality, prices) with the publishable key; column
  limits would also hit admin grants.

### Option 3: Server filter with the service role only

The server checks the session, then reads bookings with the service role filtered by email.

**Pros**:
- Least database work.

**Cons**:
- Nothing in the database enforces ownership; one bug in a query shows another tourist's bookings.

## Decision

**Chosen option**: Option 1: server issued code through our email door, ownership in definer functions.

Tourists sign in with a code or link our server requests from Supabase Auth and sends through Resend;
the database matches their confirmed Auth email to `bookings.lead_email`; staff sessions need a password
sign in.

**Implementation skills**: `supabase` (`supabase/agent-skills`, `.claude/skills/supabase/`) ·
`supabase-postgres-best-practices` (`supabase/agent-skills`, `.claude/skills/supabase-postgres-best-practices/`) ·
`resend` (`resend/resend-skills`, `.claude/skills/resend/`) · `turnstile` reference
(`.claude/skills/turnstile/references/nextjs-app.md`)

## Rationale

Sign up off is a deliberate staff protection, and keeping it means the only way to create an account
is our server action, which already has Turnstile and the rate limit table. Sending through our email
door keeps one place for email (rule 4) and gives Arabic emails from the same messages file as the
site. Checking the code in the browser follows spec 0002's sign in (Supabase's per visitor limit
applies to the real address, not Vercel's shared ones); since anyone can call Supabase's check endpoint
directly anyway, the real guard is an 8 digit code that expires in 10 minutes. Definer functions are
the narrowest database door: they decide ownership in Postgres (rule 3) and return only what the list
needs.

Marking tourists in `app_metadata` (which only the service role can write) and refusing staff emails
gives a clean split: a user is either staff (has a `staff_members` row) or tourist (has the mark), never
both. Requiring a password `amr` for staff closes the emailed code path into staff areas that Supabase
leaves open. Matching by the confirmed Auth email, lowercased, is the rule the admin search already
uses for lead emails (spec 0009 AC-1), and `bookings.lead_email` is already stored lowercased.

## Feature design

**Data model sketch**: no new table. Tourists are `auth.users` rows with `raw_app_meta_data.account =
'tourist'` and `raw_user_meta_data.locale`. Migration `tourist_accounts` adds (all functions definer,
`search_path = ''`, `revoke all ... from public, anon`):
- `private.tourist_email()` (stable): `lower(email)` of the caller's `auth.users` row when
  `email_confirmed_at` is set, the tourist mark is present, no `staff_members` row exists, and the
  email still equals `raw_app_meta_data.tourist_email` (the address the sign up proved, set only by the
  service role; security review H1); else null.
- `api.my_tourist_email()` (stable): returns `private.tourist_email()`. `execute` to `authenticated`.
- `api.my_bookings()` (stable): rows of `reference`, `trip_title` (live trip; built with
  `agency_name_ar` instead of a trip Arabic title, build record 1),
  `agency_name` (live agency), `departs_at` (booking snapshot), `adults`, `children`, total (booking
  snapshot), `status`, `latest_refund_status` (latest refund of the booking's payments by
  `created_at`), for bookings with `lead_email = private.tourist_email()` in the AC-7 states, ordered as
  AC-7, limit 100. `execute` to `authenticated` only.
- `api.my_booking_access(p_reference text) returns boolean` (stable): the same match and states for one
  reference. `execute` to `authenticated` only.
- `private.current_staff()` replaced: adds the `amr` password check (AC-17), keeping spec 0002 and 0011
  behaviour otherwise.
- `private.purge_unconfirmed_tourists()` with its audit entry and daily pg_cron schedule (AC-14).
- The `staff_members` guard trigger refuses a tourist marked user (`tourist_account`, AC-11).
- Index `bookings (lead_email) where lead_email is not null`.

Local `supabase/config.toml`: `[auth.email] otp_length = 8`, `otp_expiry = 600`; `[auth]
enable_signup` stays false (the `[auth.email] enable_signup` email provider switch stays true, as
today).

**State transitions** (tourist session): signed out → code requested (page state only) → signed in
(code or link) → signed out. Unconfirmed tourist user → confirmed on first successful check → deleted
by the purge if never confirmed within 24 hours of its last code.

**API surface**:
| Surface | Kind | Inputs | Output | Auth | Errors |
|---|---|---|---|---|---|
| `/[locale]/bookings` | page | none | sign in steps or the list | public; tourist for the list | staff → `/staff` |
| `requestTouristCode` | action | email, turnstileToken, locale | generic "sent" at 1.5 s; work in `after()` | public + Turnstile + limits | `bot_check_failed`, `invalid_email`, `rate_limited` |
| browser `verifyOtp` | Supabase Auth | email + code, or token hash | session cookies | public, Supabase per address limit | invalid or expired |
| `confirmTouristSession` | action | none | ok, or signs out a non tourist session | the new session | `invalid_code` |
| `/[locale]/bookings/sign-in` | page | `?token=` | "Sign in" button | public | expired link message |
| `signOutTourist` | action | none | redirect to `/bookings` | tourist only | none |
| `/[locale]/bookings/[reference]` | page (existing) | reference | booking page | existing tokens, or tourist + `my_booking_access` | 404 |
| `api.my_tourist_email()` | RPC | none | email or null | tourist session | null |
| `api.my_bookings()` | RPC | none | rows (AC-7) | tourist session | empty when not a tourist |
| `api.my_booking_access(reference)` | RPC | reference | boolean | tourist session | false |

**Value sourcing**:
| Action | Value | Source |
|---|---|---|
| `requestTouristCode` | normalized email | input, `trim().toLowerCase()`, Zod email, at most 254 |
| `requestTouristCode` | staff check | `staff_members.email` (service role) |
| `requestTouristCode` | code and token hash | `auth.admin.generateLink` `properties.email_otp`, `properties.hashed_token` |
| `requestTouristCode` | email language | the `locale` input (route locale) |
| `requestTouristCode` | Turnstile result | as spec 0004, action `tourist_sign_in` |
| `requestTouristCode` | address hash, email hash | spec 0004 client hash; AC-9 email HMAC with `APP_HMAC_SECRET` |
| `requestTouristCode` | limits, cap, answer time | `platform.touristSignIn` = { request: { ip: 5, email: 3, windowMinutes: 10 }, cap: { hour: 20, day: 30, warnAt: 15 }, answerMs: 1500 } |
| sign in email | subject, body, sender | `messages/*.json` `touristSignInEmail.*`; `EMAIL_FROM` |
| sign in email | link | `appOrigin()` + `/<locale>/bookings/sign-in?token=<hashed_token>` |
| sign in email | validity text | Supabase `otp_expiry` 600 s (local config; owner sets it on the cloud) |
| code field | digits | input, Arabic Indic digits and spaces normalized to 8 ASCII digits |
| link sign in | verify type | recorded in AC-0 |
| `/bookings` | "Signed in as" | `api.my_tourist_email()` |
| `/bookings` list | which bookings, fields | `api.my_bookings()` (live trip title and agency name, booking snapshots for time and total) |
| `/bookings` list | trip title by language | `trip_title` as entered; agency name from `agency_name_ar` on `/ar` when set (build record 1) |
| `/bookings` list | times | `departs_at` snapshot in `Africa/Cairo` |
| `/bookings` list | status label | AC-7 table from `status`, `departs_at`, `latest_refund_status` |
| booking page | tourist access | `api.my_booking_access(reference)` under the tourist session |
| guards | tourist or not | `getClaims().claims.app_metadata.account` |
| staff guards | password sign in | `amr` claim (AC-17) |
| purge | last code sent | the `auth.users` column recorded in AC-0 |
| confirmation email | My bookings link | `appOrigin()` + `/<locale>/bookings` |

**Key invariants**:
- A user is staff or tourist, never both (AC-3, AC-11).
- Only the service role creates tourist users and sets the mark; public sign up stays off.
- A tourist sees a booking only when its `lead_email` equals their confirmed Auth email, that email is
  still the one their sign up proved, and its state is in AC-7, decided in Postgres.
- A tourist session grants view only; acting on a booking still needs the checkout cookie (rule 9).
- Staff data needs a password sign in (`amr`), whatever else the session has.
- Our sign in answer and its timing are the same for every email. Supabase Auth's own public endpoints
  can still tell whether an address has an account (security review L1, accepted pending the owner's
  decision on Auth CAPTCHA).

**Security model**: tourists hold an `authenticated` session with no staff row, so every existing
policy and staff function refuses them. Their only new database rights are `execute` on the three `api`
functions; `anon` and `public` get nothing (pgTAP checks). Public pages keep the cookieless public
client, so a tourist session changes no public read. Known and accepted: a tourist may set a password
through Supabase Auth with their own session; a password sign in at `/login` lands on `/bookings`
(AC-10). An email change matches nothing: the match needs the address the sign up proved (security
review H1). Anyone can
make Supabase email its own English code to an existing tourist, limited by Supabase's per email rate
limit; for staff emails that session is now useless (AC-17). Anyone can book with someone else's email
today, and that person already gets the confirmation email; with an account they also see it in their
list, the same information. Up to 24 hours of junk unconfirmed users is capped by Turnstile, the AC-9
limits, and the AC-9b cap, with a Sentry warning when a limit is hit.

**Configuration required**: no new environment variable. Owner steps on the cloud project before
merge: Authentication settings "Allow new users to sign up" stays off; Email provider on with
"Confirm email" on and "Secure email change" on; Email OTP length 8; Email OTP expiration 600 seconds
(this also shortens other Supabase email links); rate limit for token verifications left at its
default. After merge (the app must send the current password first): "Require current password" on.

**Critical test scenarios**:
- AC-0 probe passes on local Supabase before other work, verifies **AC-0**
- End to end (390px, EN and AR): book as a guest with email A, then sign in at `/bookings` with A
  (code read from the local outbox, typed in Arabic digits on `/ar`), see the booking with its label,
  open it; sign out, verifies **AC-1**, **AC-2**, **AC-5**, **AC-7**, **AC-8**, **AC-12**
- Link sign in: open the emailed link, press Sign in, land on the list; the same link again fails,
  verifies **AC-6**
- A signed in tourist with email B gets 404 on A's booking and an empty list; A gets 404 on A's own
  active hold, verifies **AC-7**, **AC-8**
- A staff email gets the same answer at the same time, no email, and no auth user created; tourist
  marked users cannot be added as staff, verifies **AC-3**, **AC-11**
- A tourist session opening `/admin`, `/portal`, `/account/two-step` lands on `/bookings`; a staff
  session opening `/bookings` lands on `/staff`; pgTAP: a tourist JWT reads nothing from bookings,
  travelers, payments, refunds, staff tables, and every staff `api` function refuses, verifies **AC-10**
- pgTAP: a staff JWT with `amr` only `otp`, or none, gets no staff row and no admin rights; with
  `password` it works as before, verifies **AC-17**
- Limits: sixth request from one address and fourth for one email get `rate_limited`, verifies **AC-9**
- Global cap: past 20 requests in an hour or 30 in a day every email gets `busy` and nothing is sent; the
  hour is checked first; a warning from the 15th in a day (unit tests), verifies **AC-9b**
- pgTAP: `my_bookings` matches only the confirmed tourist email and the AC-7 states; an unconfirmed user
  gets nothing; `anon` cannot execute any new function; purge deletes an unconfirmed tourist whose
  creation and last code are 25 hours old, keeps one with a code sent 1 hour ago, keeps a confirmed one,
  and writes one audit entry, verifies **AC-7**, **AC-14**
- Unit: answer exactly at 1.5 s on the staff, new, existing, and failed send paths; email and digit
  normalization; label mapping; Sentry payload without email, verifies **AC-3**, **AC-7**, **AC-15**

## Build plan

Position 14 (after gate G2, before 13), one slice, one migration, tracer bullet order.

1. AC-0 probe test against local Supabase (`otp_length = 8`, `generateLink` for new and confirmed users,
   both verify types, second code, expiry, last code column, `amr`, sign up off, auth user delete).
   Stop and ask if it fails. Satisfies **AC-0**
2. pgTAP tests first, then migration `tourist_accounts`: `private.tourist_email`, the three `api`
   functions, `current_staff()` with the `amr` check (claims helper updated), the staff guard refusal,
   the purge with its audit entry and schedule, the index, grants and revokes; `config.toml`;
   `npm run db:types`. Satisfies **AC-7**, **AC-8**, **AC-10**, **AC-11**, **AC-14**, **AC-17**
3. `src/lib/tourists/`: email and digit normalization, email HMAC, `platform.touristSignIn`, the fixed
   answer time, the tourist claim check, the AC-7 label mapping, with unit tests; staff session helper
   gains the `amr` check. Satisfies **AC-3**, **AC-7**, **AC-9**, **AC-17**
4. Email door: the sign in email (EN, AR, plain text, escaped, idempotency key, outbox kind) and the
   confirmation email line. Satisfies **AC-4**, **AC-13**
5. Server actions `requestTouristCode` (Turnstile, limits, `after()` work through `admin.ts`),
   `confirmTouristSession`, `signOutTourist`, with unit tests. Satisfies **AC-3**, **AC-5**, **AC-9**,
   **AC-12**, **AC-15**
6. Guards: tourist redirect from staff areas, staff redirect from `/bookings`, booking page tourist
   access path (view only). Satisfies **AC-8**, **AC-10**
7. UI (EN, AR right to left, 360/390/430 then desktop): `/bookings` steps (browser `verifyOtp`) and
   list, `/bookings/sign-in`, header and phone menu link, booking page link, messages in
   `messages/*.json`, privacy page line on account deletion, analytics events and replay masking.
   Satisfies **AC-2**, **AC-5**, **AC-6**, **AC-7**, **AC-13**, **AC-14**, **AC-15**
8. End to end tests (Playwright, EN and AR); spec 0004 suites pass with the AC-29 email line updated.
   Satisfies **AC-1**, **AC-5**, **AC-6**, **AC-8**, **AC-10**
9. Docs: rule 9 amended in `context/project-overview.md` §4 (and the `AGENTS.md` summary line),
   `context/architecture.md` tourist accounts section, G3 checklist line (accounts kept), tracker;
   fresh slice and security reviews before merge. Satisfies **AC-8**, **AC-16**

## Build record (2026-12-05)

**AC-0 proved** on the local stack before anything else was built (`e2e/tourist-platform.spec.ts`, kept
in the e2e suite so a Supabase change fails loudly), so no stop was needed:
- `createUser` with the mark makes an unconfirmed user; a second call answers `email_exists`.
- `generateLink({ type: "magiclink" })` returns an 8 digit `email_otp`, a `hashed_token`, and
  `verification_type` `magiclink`, sends no email, and works for new and confirmed users.
- **Verify type: `email`** for both the code and the link's token hash (`magiclink` is also accepted
  but deprecated in the client). Each works once; the link also spends the code of the same request.
  The first use sets `email_confirmed_at`.
- **A second request replaces the first**: the earlier code answers `otp_expired`.
- A code older than 600 seconds answers `otp_expired`.
- **Last code column: `recovery_sent_at`** (`confirmation_sent_at` stays null); the purge reads
  `greatest(recovery_sent_at, confirmation_sent_at)`, else `created_at`.
- **`amr`**: a code or link session lists only `otp`; a password session lists `password`; both survive
  a refresh.
- `signInWithOtp` for an unknown email answers `signup_disabled` and creates no user.
- A migration owned function can delete an `auth.users` row.

**Differences from the text above** (each kept to the spec's intent; listed for the reviews and owner):
1. Trips have no Arabic title column, so `api.my_bookings()` returns `agency_name_ar` instead of
   `trip_title_ar`: on `/ar` the agency name shows in Arabic when set (the site's convention) and the
   trip title as entered, marked English.
2. AC-7 labels: refunds of a duplicate payment (`reason = 'duplicate_payment'`, the booking stays
   confirmed) are left out of `latest_refund_status`, so such a booking keeps "Confirmed"; any other
   refund labels the row as the table says.
3. AC-17's `amr` check sits in `private.current_login()`, so every staff helper inherits it, including
   `my_login_id()`: a code session for a staff email cannot read its own staff row either.
4. New `api.is_tourist_email(p_email)` (service role only): `generateLink` would create a user for an
   unknown email, so it runs only for a user just created or one that carries the mark (AC-3); staff
   creation and `admin:create` use it for AC-11's message.
5. The phone menu no longer exists (owner, 2026-12-05), so "My bookings" is in the site header at every
   width (an icon below 640px). The checkout header stays enclosed; the booking page has its own link.
6. Two extra answers on the sign in steps: `verify_limited` when Supabase's verify limit answers 429,
   and `unavailable` on an unexpected failure.
7. The privacy page line (AC-14) sits in section 11, "Retention and deletion", in both languages.

**Probed later (2026-12-06, local):** a token issued after an admin's TOTP step lists `[password,
totp]` and keeps both on refresh, so the `amr` check does not lock admins out. A tourist's own
`updateUser({ email })` stays pending (`email_change`) and leaves `auth.users.email` unchanged on the
local stack; the database pins the proved address anyway (H1).

**Review fixes (2026-12-06)**; reviews in `docs/reviews/2026-12-06-0012-slice-review.md` and
`docs/reviews/2026-12-06-0012-security-review.md`:
8. Sign up stores `app_metadata.tourist_email`; `private.tourist_email()` matches only while the Auth
   email still equals it (H1, slice C1). `api.is_tourist_email` keeps checking the mark only, since its
   message is about which account holds the address.
9. `changeOwnPassword` sends `current_password` to Supabase Auth too, and maps its
   `current_password_invalid` and `current_password_required` codes to the wrong password message
   (M1). Until the owner turns "Require current password" on, the code session path into a staff
   password stays open for agency logins, as it was before through `/recover`.
10. If `generateLink` returns a plain user it just made (the purge raced the request), that user is
    deleted, so the email is not blocked for good (I2).
11. Analytics and error reports strip `token`, `access_token`, `refresh_token`, and the other sensitive
    keys from a fragment written as parameters, not only from the query (L4).
12. The global cap of AC-9b (M2), built on the owner's word of 2026-12-06. E2e requests at most 9
    codes a run (18 with CI's one retry), under the hourly cap on CI's fresh database.

**Tests**: pgTAP `120_tourist_accounts` (97 tests) and the `amr` claim in every staff test (full run 29
files, 1244 tests); unit tests for claims, normalization, labels, the actions (answer at exactly 1.5 s
on every path, no email in reports), the send work, the email, the access rules, the staff guards, the
staff password change, the fragment scrub, and the global cap (1159 in all); e2e `tourist-accounts.spec.ts` (3
journeys, EN and AR, with the link page's `Referrer-Policy`), `tourist-platform.spec.ts` (AC-0 and the
two later probes; all 5 pass locally), and the AC-13 line in `payment.spec.ts`, run on GitHub Actions.

## Consequences

**Positive**:
- Tourists find every booking with one email, even old ones, without changing checkout.
- No new service, secret, or table; reuses Supabase Auth, the email door, Turnstile, and rate limits.
- Closes the emailed code path into staff areas.

**Negative / tradeoffs**:
- Adds days before launch (position 14 plus its security review) while the launch date is owed.
- Staff cannot use their staff email as tourists.
- Unconfirmed users exist for up to 24 hours; test tourist accounts stay in production after G3.
- `otp_expiry` 600 applies to every Supabase email link on the project.
- A victim's sign in can be delayed up to 10 minutes by spending their request limit.

**Neutral**:
- `/bookings` becomes a page; the existing `/bookings/<reference>` routes are unchanged.
- The booking page gains a third, view only access path; rule 9 text changes.
- `current_staff()` changes again after spec 0011; its pgTAP claims helper gains `amr`.

## Follow-up

- [ ] Reviews (P2): own spec; the `/bookings` list gets a "Write a review" slot then (owner, 2026-11-30).
- [ ] Position 10: self service cancel may show on `/bookings` rows once built.
- [ ] Revisit self service account delete if tourists ask for it.
