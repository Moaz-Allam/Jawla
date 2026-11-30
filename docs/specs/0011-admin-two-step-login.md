# 0011. Admin two step login with an authenticator app (gate G2)

**Date**: 2026-11-29
**Status**: In Progress

## Summary

Every admin must sign in with their password and then a 6 digit code from an authenticator app
(TOTP, a time based one time code). It uses Supabase Auth's built in support, so there is no new
provider and no new table. The database itself refuses admin rights to a session that has only
passed the password step, and the app sends such an admin to a setup or code page. Agency logins do
not change. A lost phone is fixed by the owner with a script. The build starts by proving, on the
local stack, that a password alone cannot swap the authenticator.

## Context

Gate G2 requires that admins sign in with authenticator app two step login (spec 0002 follow-up,
build plan gates table). An admin can cancel bookings, request refunds, see every booking with lead
contacts, and manage agencies and staff, so a stolen admin password today is a full takeover.

Staff auth (spec 0002, `context/architecture.md` → Staff auth and roles) keeps authorization in the
database: `private.current_staff()`, `private.is_admin()`, and the policies and `api` functions built
on them, plus app guards (`getStaffSession`, `guardStaffPage`, `requireStaff`, `requireAdmin` in
`src/lib/auth/session.ts`, routing in `src/lib/auth/access.ts`) that every staff page and server action
calls first, before any secret key use. Sign in is browser side Supabase Auth with email and password;
logins are created by `npm run admin:create` or by an admin; temporary passwords force a change on
first sign in.

Supabase Auth issues sessions at assurance level `aal1` (password) and raises them to `aal2` after a
verified second factor; the signed access token carries this as the `aal` claim, which Postgres reads
with `auth.jwt()` (also inside definer functions, from the request settings). TOTP factors live in
Supabase's own `auth.mfa_factors`. Supabase has no recovery codes, and its MFA verification rate limit
is per IP address, not per account. The architecture rule "never read JWT claims for authorization"
targets user editable data (`user_metadata`); `aal` is set by Supabase Auth itself.

This touches authentication for the role with the most access: the security model and audit
entries are mandatory (rule 7).

## Requirements

**User stories**:
- As the owner, I want every admin session to need a code from the admin's phone, so a leaked
  password alone cannot cancel, refund, or read bookings.
- As an admin, I want to set this up once with any authenticator app, then enter a code at each sign
  in, so it stays quick.
- As the owner, I want to restore an admin who lost their phone, so nobody is locked out for good.

**Acceptance criteria**:

- **AC-0 (proof before building on it)**: A local stack test (pgTAP or an e2e step, before any other
  task) shows, for a password only (`aal1`) session of a user who **has a verified TOTP factor**:
  `mfa.unenroll` of that verified factor is refused; `mfa.enroll` of another factor is refused (or,
  if Supabase allows it, the new factor can never raise the session to `aal2` while the verified one
  exists); and the session stays `aal1` after a token refresh while a session that reached `aal2`
  stays `aal2` after a refresh. It also records whether Supabase rejects reusing the same code
  within its 30 second step, and the format the local `auth.mfa_factors.secret` uses. Results are
  written into this spec (a short "Proved" note under AC-0). If either refusal does not hold, the
  build stops and a database side guard is designed first (back to `/architect`).

  **Proved** (2026-11-29, local stack, Supabase Auth `gotrue v2.197.0`, `e2e/two-step-platform.spec.ts`,
  kept in the e2e suite so a platform change fails loudly): for an `aal1` session of a user with a
  verified TOTP factor, `mfa.unenroll` of that factor and `mfa.enroll` of another are both refused with
  `insufficient_aal`; the verified factor stays the only one. An `aal2` session stays `aal2` after
  `refreshSession`, and an `aal1` session stays `aal1`. **Code reuse is accepted**: the same code
  verifies a second challenge within its 30 second step (Supabase keeps no used code list), so a code
  seen over a shoulder works for about 30 seconds; recorded in the tracker as an accepted pilot risk.
  Found later in the build (see Build notes): a passed code ends the user's other `aal1` sessions,
  and two verifies of one factor at once fail one of them. The local
  `auth.mfa_factors.secret` holds the plain base32 key (no column encryption locally), so `db:seed`
  can insert a fixed key. Both refusals hold: the build continues.
- **AC-1**: `private.is_admin()` returns true only when the caller is an active admin (as today)
  **and** `auth.jwt() ->> 'aal' = 'aal2'` (a missing claim counts as `aal1`). Every policy and
  `api`/`public` function that relies on it therefore refuses an `aal1` admin session. Agency checks
  (`private.my_agency_id()` and agency policies) do not change. The admin's own `staff_members` row
  stays readable at `aal1` (the `my_login_id` policy) so the session can be routed; its own row
  update policy (`user_id = my_user_id()`, display name and phone only) stays as is and is gated in
  the app (AC-2). No function that relies on `is_admin()` is called without a user JWT (cron and
  system routes use the secret key and never evaluate it); the build confirms this with a grep and
  notes it.
  *Amended (G2 review, 2026-11-30):* `is_admin()` also requires the token's `session_id` to name a
  live `aal2` row of this user in `auth.sessions` (a reset or sign out ends admin rights on the next
  request, not when the token expires) and at most one verified factor. The own row update at `aal1`
  is refused in the database too (trigger `staff_members_two_step_guard`) once the admin has a
  verified factor.
- **AC-2**: The staff session carries `aal: "aal1" | "aal2"` from `getClaims().claims.aal` (missing
  → `"aal1"`) and, for admins, `hasVerifiedFactor: boolean` (read with the user's session from
  `auth.mfa.listFactors()`, cached per request). Routing order in `staffPageRedirect`: anonymous →
  `/login`; inactive → `/access-disabled` (unchanged); password mark → `/account/password`; then, for
  an admin at `aal1`, every staff page except `/account/password` and the new page value `two-step`
  goes to `/account/two-step`. Server actions: `checkAccess` returns the new code `two_step_required`
  for an admin at `aal1` before any work (including any secret key call), with one exception: an admin
  with **no** verified factor may use `changeOwnPassword` and `updateOwnProfile` at `aal1` (needed to
  clear a temporary password before setup); once a factor exists, those need `aal2` too. Agency
  logins never see `/account/two-step` (it redirects them to their portal home via the existing
  `homeFor`). Files audited for secret key use behind the guards are listed in the build notes, and
  a unit test asserts every `requireAdmin()` caller gets `two_step_required` at `aal1`.
  *Amended (build):* for an admin who already has a verified factor, the code comes before the
  password page and `two_step_required` before `must_change_password` (else a reissued temporary
  password loops). The authenticator lookup runs on every admin request and confirms the session
  with Supabase Auth; a refused lookup (4xx) counts as signed out.
- **AC-3**: `/account/two-step` (English only, like admin; `noindex`, `Cache-Control: no-store`,
  never session recorded), when the admin has **no verified factor**: removes its unverified TOTP
  factors (from `listFactors().all`, status `unverified`), enrolls a new TOTP factor with a unique
  friendly name per attempt (`Leal admin <timestamp>`), and shows the QR code as an `<img>` with a
  `data:image/svg+xml` source (never inserted as HTML, rule 11) plus the text key, with "Scan this
  with an authenticator app (Google Authenticator, Microsoft Authenticator, 1Password, or similar),
  then enter the 6 digit code." A correct code (`challenge` then `verify`) verifies the factor, raises
  the session to `aal2`, records the audit entry (AC-7), and goes to `/admin`. If the pending factor
  was replaced by another tab, verify fails with "This setup was replaced in another tab. Start
  again." and a button that reloads the page. The local `config.toml` caps enrolled factors per user
  at 2 (one verified plus one pending); the owner checks the same cap on the cloud project.
- **AC-4**: `/account/two-step`, when the admin **has a verified factor** and is at `aal1`: one
  6 digit code field; a correct code raises the session to `aal2` and goes to `/admin` (no return
  path parameter). One verified factor per admin.
- **AC-5**: A wrong or expired code shows "That code didn't work. Check the time on your phone and
  try again." and keeps the session at `aal1`; codes are numeric, exactly 6 digits, checked before
  any call. When Supabase's MFA rate limit refuses, the page shows "Too many attempts. Please wait a
  few minutes." The page always offers "Sign out". Accepted pilot risk, recorded in the tracker: the
  limit is per IP, so someone who already has the password and many addresses could guess codes
  slowly.
- **AC-6**: Once verified, the session stays `aal2` for its life (refresh keeps it, proved in AC-0 and
  asserted in e2e): no code again until the admin signs out or signs in from another browser.
- **AC-7**: Audit (rule 7) through one definer function `api.record_two_step_enrolled()`
  (`authenticated` only, revoke PUBLIC, `search_path = ''`, reads `auth.mfa_factors` for the caller's
  latest verified TOTP factor): requires the caller at `aal2` with that factor; inserts one
  `audit_log` row (`action` `staff.two_step_enrolled`, `actor_user_id` the caller, `actor_role`
  `admin`, `entity_type` `staff`, `entity_id` the user id, `new_value` `{"factor_id": …}`); when a
  row for that factor already exists it returns without writing. It is called right after setup
  succeeds and again by the admin layout on each admin page load (cheap, idempotent), so a tab closed
  between verify and the call still gets audited: the verify runs inside Supabase Auth, so the audit
  cannot share its transaction (documented exception to rule 7). Unverified factors removed during
  setup are not audited (they never granted access). Reset is audited by the script (AC-8). No key or
  code is ever stored in the audit log or logs.
- **AC-8**: `npm run admin:reset-two-step -- --env <file> --email <e> [--production]` (owner only,
  same safety as `admin:create`: prints the target host, refuses a cloud project without
  `--production`; refuses an unknown email or a non admin) lists the user's factors with
  `auth.admin.mfa.listFactors` and deletes each with `auth.admin.mfa.deleteFactor`, then calls
  `private.end_user_sessions(user_id)` (definer, service role only, deletes the user's rows in
  `auth.sessions`, which removes their refresh tokens), then writes the audit row
  `staff.two_step_reset` (`actor_role` `system`, null actor, `entity_type` `staff`, `entity_id` the
  user id) through `private.record_two_step_reset(user_id)` (service role only). The audit is written
  only after both steps succeed; a failure prints which step failed and the script can be run again.
  Accepted window: an access token already at `aal2` stays valid until it expires (Supabase default,
  about one hour); recorded in the tracker.
  *Amended (build and G2 review):* the two functions are `api.end_user_sessions(uuid)` and
  `api.record_two_step_reset(uuid, factors_removed, sessions_ended)`, service role only (`private` is
  not exposed to the Data API). The reset entry's old value is what that run removed. The one hour
  window is closed: `is_admin()` and the app both check the session, so the ended token loses admin
  rights on its next request.
- **AC-9**: New admins (from `admin:create` or the admin Staff page) and existing cloud admins with
  no factor are forced through setup on their next sign in. Accepted risk, recorded in the tracker:
  until an admin finishes setup, whoever holds the password can set up first; it is kept small by
  the owner setting up right after deploy (rollout checklist below) and by temporary passwords being
  changed on first sign in.
- **AC-10**: Local and e2e:
  - `npm run db:seed` (local only) inserts a verified TOTP factor for the local admin into the local
    `auth.mfa_factors` with a fixed, documented key (format per AC-0) and prints the key.
  - `e2e/support/totp.ts` computes RFC 6238 codes (SHA-1, 30 s, 6 digits) with Node `crypto` (no new
    dependency); it computes right before submitting and retries once with the next step when a code
    is refused at a step boundary.
  - `signIn` for admins enters the code after the password; a new `freshAdminLogin` helper creates
    an admin with the secret key (staff row, password mark cleared) for the setup journey.
  - The local `config.toml` MFA verification rate limit is raised so parallel specs from 127.0.0.1
    never trip it; if AC-0 shows code reuse is rejected, admin sign ins in parallel specs use
    separate admins or wait for the next step.
    *Amended (build):* the CLI has no key for that limit; the default covers the suite. Sign ins of
    the shared seeded admin take turns across workers (a lock file with a heartbeat), because a passed
    code ends the user's other `aal1` sessions and two simultaneous verifies of one factor fail one.
    The journey's "kept after a refresh" is a page reload; a real token refresh is proved in AC-0.
  - An e2e journey covers: a fresh admin forced through setup, a wrong code refused, a correct code
    reaching `/admin`, `aal2` kept after a refresh, a second sign in asking only for the code, and a
    password only session (signed in without entering the code) refused by an admin server action
    with `two_step_required` and sent to `/account/two-step` by an admin page.
- **AC-11**: pgTAP: the claims helper used by admin tests sets `aal` to `aal2`; new cases cover an
  admin with the claim missing, with `aal1`, and with `aal2`; the audit and session functions' grants
  and refusals.

## Options considered

### Option 1: Supabase Auth TOTP, enforced in the database and the app

Use Supabase's built in TOTP factors; `private.is_admin()` requires `aal2`; the app routes `aal1`
admins to setup or code entry.

**Pros**:
- No new provider, dependency, or table; free on the current plan.
- Enforcement where authorization already lives, so the database API cannot be used with a
  password alone.

**Cons**:
- Every pgTAP test that acts as an admin must now claim `aal2`.
- No recovery codes; a lost phone needs the owner. Rate limiting is per IP.

### Option 2: Supabase Auth TOTP, enforced in the app guards only

Same factors, but only `getStaffSession` and `requireAdmin` check `aal`.

**Pros**:
- Smaller change; database tests untouched.

**Cons**:
- A password only admin token could still call admin RLS paths and `api` functions directly.

### Option 3: An external identity provider with its own MFA

Move staff sign in to a hosted identity service.

**Pros**:
- Recovery codes, devices, and per account limits come built in.

**Cons**:
- A new provider and a sign in migration days before launch; spec 0002's auth model would be redone.

## Decision

**Chosen option**: Option 1: Supabase Auth TOTP, enforced in the database and the app.

Admins need an `aal2` session for every admin right; setup is forced, one factor each, recovery by an
owner script; the factor swap protection is proved locally first.

**Implementation skills**: `supabase` (`supabase/agent-skills`, `.claude/skills/supabase/`)

## Rationale

The project already runs on Supabase Auth, which offers TOTP at no cost, so reuse beats a new
provider (Option 3) days before launch. Spec 0002 put authorization in the database; adding the
check only to the app (Option 2) would leave the database API open to a password only admin, exactly
the case G2 exists to close. The owner picked forced setup, one factor, once per sign in, and a
script for recovery. A fresh cross check (2026-11-29) found that the design rests on Supabase refusing
a factor swap at `aal1`, so the build proves that first (AC-0) and records the remaining accepted
risks (first setup race, per IP limit, one hour token window) instead of hiding them.

## Feature design

**Data model sketch**: no new table. Factors are Supabase's `auth.mfa_factors`. Migration
`admin_two_step`: replaces `private.is_admin()` (adds the `aal2` check); adds
`api.record_two_step_enrolled()` (definer, `authenticated` only), `api.record_two_step_reset(uuid, int, int)`
and `api.end_user_sessions(uuid)` (service role only; first named `private.*`, see AC-8); every new function revokes PUBLIC and
uses `search_path = ''`. Local `supabase/config.toml`: TOTP enroll and verify on, enrolled factor cap
2, MFA verification rate limit raised for local runs.

**State transitions** (admin session): signed out → `aal1` (password) → [password mark → password
changed] → no verified factor: setup → `aal2`; verified factor: code → `aal2`. Sign out or reset
returns to signed out. Agency sessions: unchanged.

**API surface**:

| Surface | Kind | Inputs | Outputs | Auth | Key errors |
|---|---|---|---|---|---|
| `/account/two-step` | page | none | setup (QR, key) or code form | admin at `aal1` | redirects: agency → `homeFor`, `aal2` admin → `/admin` |
| setup / code | browser Supabase Auth: `mfa.listFactors`, `unenroll` (unverified only), `enroll`, `challenge`, `verify` | factor id, 6 digit code | session at `aal2` | the admin's session | invalid code, replaced setup, rate limited |
| `api.record_two_step_enrolled()` | RPC | none | void | `aal2` admin with a verified factor | `forbidden` |
| `api.end_user_sessions(uuid)` / `api.record_two_step_reset(uuid, int, int)` | RPC | user id (and removed counts) | sessions ended / void | service role only | not found, not an admin, factors or sessions remain |
| `npm run admin:reset-two-step` | owner script | `--env`, `--email`, `--production` | printed result per step | secret key (rule 4 exception, like `admin:create`) | unknown email, not an admin, cloud without `--production` |

**Value sourcing**:

| Action | Value | Source |
|---|---|---|
| Admin check | assurance level | `auth.jwt() ->> 'aal'` (DB), `getClaims().claims.aal` (app); missing → `aal1` |
| Routing / password exception | has a verified factor | `auth.mfa.listFactors()` with the user's session (`totp`, verified) |
| Setup cleanup | unverified factors | `listFactors().all` filtered to TOTP with status `unverified` |
| Setup | QR code and text key | `mfa.enroll` response (`totp.qr_code`, `totp.secret`), shown once, never stored by us |
| Setup | friendly name | `Leal admin ` plus the attempt's timestamp |
| After code | destination | always `/admin` |
| Audit enrolled | actor, factor id | `auth.uid()`; the caller's latest verified TOTP row in `auth.mfa_factors` |
| Audit enrolled (missed) | trigger to record | the admin layout's call on each admin page load |
| Reset | factors, user | `auth.admin.mfa.listFactors` for the user resolved from the email via `staff_members` |
| Reset | sessions ended | rows in `auth.sessions` for that user (refresh tokens go with them) |
| Local seed | local admin key | a fixed constant in `scripts/db-seed.mjs`, local only, documented public test data, stored in the format AC-0 records |
| E2E codes | current code | RFC 6238 from the seeded key or the key shown at setup |
| Rate limit | refusal | Supabase Auth MFA verification limit; its error code maps to the AC-5 message |

**Key invariants**:
- No admin right without `aal2`, in the database and the app.
- A password only session can never remove or replace a verified factor (proved in AC-0).
- One verified TOTP factor per admin.
- Keys and codes are never stored by the app, logged, sent to analytics, or recorded in replay.

**Security model**: admins only. The setup key is shown only to the signed in admin on a
`noindex`, unrecorded, `no-store` page; the QR code is an image, never raw HTML. Reset is owner only
(secret key, target host printed, `--production` for the cloud) and ends every session of that user.
Accepted risks, recorded in the tracker: the first setup race (AC-9), the per IP rate limit (AC-5),
and the one hour token window after a reset (AC-8). Audit entries for setup and reset (rule 7, with
the documented exception for setup). Rule 10 holds: no new secret reaches the client.

**Configuration required**: no new variable. Owner checks on the cloud project before merge:
Authentication → Multi Factor → TOTP enrollment and verification on; the enrolled factor cap.

**Rollout checklist (owner)**: 1. turn TOTP on in the cloud dashboard; 2. merge (deploy); 3. sign in
at once and set up your authenticator; 4. confirm `/admin` works and the audit page shows
`staff.two_step_enrolled`; 5. keep the secret key and a working terminal ready: if you lose access,
`npm run admin:reset-two-step` is the way back in.

**Critical test scenarios**:
- AC-0 proof: factor swap refused at `aal1`; `aal` survives refresh; code reuse and secret format
  recorded, verifies **AC-0**.
- pgTAP: `aal1` and missing claim refused, `aal2` allowed, agency unchanged, function grants and
  refusals, verifies **AC-1**, **AC-7**, **AC-11**.
- Unit: routing order, the password and profile exception, every `requireAdmin()` caller refused at
  `aal1`, code validation, verifies **AC-2**, **AC-4**, **AC-5**.
- E2E: forced setup, wrong then correct code, refresh, code only on second sign in, password only
  session refused, verifies **AC-3**, **AC-4**, **AC-5**, **AC-6**, **AC-9**, **AC-10**.
- Script: refuses non admin and cloud without `--production`; removes factors, ends sessions, then
  audits, verifies **AC-8**.

## Build plan

Tracer bullet: prove the platform behavior, then the database rule (the real lock), then the route,
then tooling.

1. AC-0 proof test on the local stack; write the "Proved" note into this spec; stop and return to
   `/architect` if either refusal fails, satisfies **AC-0**.
2. Migration `admin_two_step` (is_admin with `aal2`, the three functions, grants) and local
   `config.toml` changes; pgTAP claims helper and new cases; grep confirming no non JWT caller relies
   on `is_admin()`, satisfies **AC-1**, **AC-7**, **AC-11**.
3. App guards: `aal` and `hasVerifiedFactor` in the session, routing order, `two_step_required`, the
   password and profile exception, error map, unit tests, files audited listed, satisfies **AC-2**,
   **AC-9**.
4. `/account/two-step` page and form (setup, code, errors, replaced setup, rate limit, sign out) and
   the audit call there and in the admin layout, satisfies **AC-3**, **AC-4**, **AC-5**, **AC-6**,
   **AC-7**.
5. Owner script `admin:reset-two-step` with tests, and its line in AGENTS.md Commands, satisfies
   **AC-8**.
6. Seed key in `db:seed`, `e2e/support/totp.ts`, `signIn` with the code, `freshAdminLogin`, the e2e
   journey, existing specs kept green, satisfies **AC-10**.
7. Docs: architecture Staff auth (the `aal2` rule and its JWT claim exception), the tracker (accepted
   risks, owner checks, rollout checklist), satisfies **AC-1**, **AC-5**, **AC-8**, **AC-9**.

## Consequences

**Positive**:
- A leaked admin password alone no longer opens anything; G2's auth item is met.
- No new provider, dependency, or cost.

**Negative / tradeoffs**:
- Every pgTAP test acting as an admin needs the `aal2` claim; a missed one fails loudly.
- No recovery codes: a lost phone waits for the owner to run the script.
- Accepted risks: the first setup race, per IP rate limiting, and the one hour token window after a
  reset.
- Local development needs the seeded key in an authenticator app (or the e2e helper) to use admin
  pages.

**Neutral**:
- One migration (functions only, no table). Every current admin is forced through setup on their
  next sign in after deploy.

## Follow-up

- [ ] Owner: the rollout checklist above (TOTP on in the cloud before merge; set up right after).
- [ ] If AC-0 fails: a database side guard against factor swaps, through `/architect`.
- [ ] Later, if agencies ask: optional two step login for agency logins (not in G2).
- [ ] Later: per account code attempt limits (a Supabase MFA verification hook) if the per IP limit
      proves too weak.

## Build notes

Recorded during `/develop` (2026-11-29/30, branch `pos/g2-admin-two-step`).

- **Reset functions are in `api`, not `private`.** `private` is not exposed to the Data API, so the
  owner script could not call `private.end_user_sessions` or `private.record_two_step_reset`. They are
  `api.end_user_sessions(uuid)` and `api.record_two_step_reset(uuid)`, execute for `service_role` only
  (same pattern as `api.apply_fx_rates`; owner decision 2026-10-09 puts definer functions in `api`).
  `api.record_two_step_reset` also refuses while any factor or session is left (`factors_remain`,
  `sessions_remain`), so the audit entry can only follow a finished reset.
- **The code comes before a password change for an admin who already has an authenticator.** The
  spec's routing order (password mark, then the two step page) would loop for an admin whose password
  was reissued by another admin: the password page's action needs `aal2` once a factor exists, and
  the two step page would send them back to the password page. So for an admin with a verified factor
  at `aal1`, every staff page (the password page included) goes to `/account/two-step`, and
  `checkAccess` returns `two_step_required` before `must_change_password`. An admin with no factor
  still changes a temporary password first, then sets up (as the spec says).
- **`/account/two-step` is English only in `proxy.ts`** like `/admin` (`/ar/account/two-step` goes to
  the English page, and Arabic is never auto detected there), else the language cookie would bounce it.
- **MFA rate limit:** Supabase CLI 2.118 has no `config.toml` key for it (`GOTRUE_MFA_RATE_LIMIT_CHALLENGE_AND_VERIFY`
  is not passed to the local Auth container). The local default (15 per minute per address with a
  burst of 30, for challenge and for verify separately) covers the e2e suite at 2 workers.
- **Two more Supabase Auth facts (found by the parallel e2e run, then checked with a direct script):**
  when one session passes the code, Supabase ends every other `aal1` session of that user (its
  `aal2` sessions stay), and two verifies of the same factor at the same moment fail one with a 500.
  The first is good for security (a password only session dies when the real admin signs in), but a
  second browser that was waiting at the code page is signed out: the page then says "This sign in
  has ended ... Sign in again." with a link to the login page, and `getStaffSession` treats a
  refused authenticator lookup (4xx) as signed out (fail closed) instead of an error page. In e2e,
  sign ins of the shared seeded admin take turns across workers (a lock file from the password to
  the code in `e2e/support/staff.ts`); journeys with their own admin need no lock.
- **`Cache-Control: no-store`:** the page reads the session cookie, so Next serves it dynamic with
  `no-store` (Next overwrites page cache headers set in `next.config`); the e2e journey asserts it.
- **AC-1 grep:** the functions whose body calls `is_admin()` are `private.caller_kind`,
  `api.admin_trip_departures`, `api.admin_cancel_booking`, and `api.record_two_step_enrolled`, plus
  the policies. The four pg_cron jobs (`purge_abandoned_checkouts`, `reconcile_tick`,
  `fx_refresh_tick`, `operations_tick`) never call it, and `caller_kind()` returns `system` before
  evaluating it when there is no user. Without a user JWT `is_admin()` was already false (no staff
  row), so no system path changes.
- **Secret key use behind the staff guards (AC-2):** `src/lib/admin/actions.ts`,
  `src/lib/auth/access-sync.ts` (called from admin actions after their guard), and
  `src/lib/auth/actions.ts` (clearing the password mark after `changeOwnPassword`'s guard). The other
  secret key users (`src/lib/bookings/*`, `src/lib/fx/rates.ts`) are tourist checkout and cron paths
  that never run as staff. `src/lib/actions/guards.test.ts` runs every admin action at `aal1` (claim
  missing and `aal1`, with and without a factor) and asserts `two_step_required` with no secret key
  call.
- **pgTAP claims:** there is no shared claims helper; each test sets `request.jwt.claims` inline, so
  every admin claim in the existing tests now carries `"aal":"aal2"` (agency claims unchanged).

### G2 review fixes (2026-11-30)

Fresh slice and security reviews: `docs/reviews/2026-11-30-g2-two-step-slice-review.md` and
`docs/reviews/2026-11-30-g2-two-step-security-review.md`. No critical or major finding. Done:

- **C1 (medium):** an `aal2` token outlived the reset by up to an hour and could create an admin that
  survives it. `is_admin()` now requires a live `aal2` session row of the caller (`session_id` claim,
  `auth.sessions`, `not_after`), and the app asks Supabase Auth on every admin request (a refused
  lookup is signed out). pgTAP covers the missing, ended, `aal1`, and foreign session; the e2e
  journey sends a reset phone back to the login page.
- **L1 (high if true):** a pending factor left during setup. Probed: Supabase deletes the other
  pending factors when one is verified, so it does not hold on gotrue v2.197.0. Kept as a platform
  test, and setup now removes any other factor after a successful verify.
- **C3 (low):** `is_admin()` refuses with more than one verified factor; the setup audit records
  every verified factor without an entry.
- **C2 (low):** an `aal1` admin with an authenticator can no longer edit their own row through the
  Data API (trigger). Phone values stay out of the audit log (no personal data in audit values).
- **L3 (medium if true):** probed: password and email changes at `aal1` are refused
  (`insufficient_aal`); now in the platform test.
- Slice minors: stronger `aal1` pgTAP cases (a real departure, a verification document, admin
  cancel refused); the reset entry stores what was removed; the script's audit failure says to rerun
  before the admin signs in; script tests cover every step's failure; the e2e lock has a heartbeat.

Left for later (tracker): per account code attempt counting and alerts (L2), a maximum `aal2`
session age, and a reset option that also issues a temporary password (until then the runbook after
a compromise is: disable the staff row first, then reset).

