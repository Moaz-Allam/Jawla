# Gate G2 security review: admin two step login (spec 0011)

**Reviewer**: project agent `security-reviewer` (Claude Opus 5.5), fresh context, read only. It did not write the code.

**Scope**: branch `pos/g2-admin-two-step`, `git diff 7c62fb2..HEAD` (5 commits), against `main` (`7c62fb2`). Migration `supabase/migrations/20261129215621_admin_two_step.sql`, every earlier migration and policy that gates admin rights, `src/lib/auth/` (access, session, actions, two-step*), `src/proxy.ts`, the page `src/app/[locale]/(staff)/account/two-step/`, the admin layout audit call, `scripts/admin-reset-two-step.mjs`, `scripts/db-seed.mjs`, `e2e/support/staff.ts`, `e2e/support/totp.ts`, `supabase/config.toml`.

**Run** (LOCAL stack only, nothing on the cloud project):
- Read-only SQL: function grants, RLS status, views, publications, the foreign keys to `auth.sessions`, and `auth.mfa_factors` timestamps.
- A rolled-back `begin read only` probe that set the seeded admin's claims at `aal1` and then at `aal2`, across tables, storage, and the admin RPCs.
- The local JWKS and the Auth container's MFA settings (no key values printed).
- `npm run test:db`: `110` passed. `050`, `090`, and `100` each fail one exact-count assertion because of leftover local e2e data (see the slice review).
- Vitest on `src/lib/auth`, `guards.test.ts`, and the reset script tests: 266 passed.
- No edits, no e2e.

**Verdict**: no critical finding. The database lock works: a password only (`aal1`) admin session gets no admin data on any channel the probe tried. Before merge, settle one likely high issue (L1, a pending factor surviving setup) with a test and, if needed, a one-line fix. Then decide on the medium finding (C1, an `aal2` token outliving the reset).

## The five questions

1. **Can an `aal1` admin session reach admin data or actions?** No admin data, on any channel tried. At `aal1` the probe got `is_admin = false` and zero rows from `verification` and `media` objects, `bookings`, travelers, `agency_contacts`, `audit_log`, `admin_search_bookings`, `admin_payment_counts`, and `admin_list_settlements`. At `aal2` the same probe saw 4 verification objects and 49 bookings. Every admin page and server action passes the `aal2` gate first (`requireStaffPage` / `requireAdmin`; `aal1` gets `two_step_required`). One small write is left: the admin's own display name and phone through the Data API (C2).
2. **Can it remove or replace a factor?** It cannot remove or replace a verified factor: Supabase refuses both with `insufficient_aal` (AC-0, `e2e/two-step-platform.spec.ts:123-146`), and the `auth` schema is not exposed. A pending factor enrolled during setup is not covered (L1).
3. **Does the reset fully end access?** Not at once. Factors and refresh tokens are gone immediately (`ON DELETE CASCADE` confirmed for `auth.refresh_tokens` and `auth.mfa_amr_claims`). A live `aal2` access token keeps full admin rights for up to `jwt_expiry` = 3600 s (`supabase/config.toml:164`), in the Data API, storage, and the app (C1).
4. **Is anything secret logged or stored?** The app logs, sends, and stores nothing secret. Supabase Auth itself keeps the TOTP secret in `auth.mfa_factors` (plain text on the local stack).
5. **Can `record_two_step_enrolled` be forged?** No. It takes no arguments, acts only for the caller, needs `aal2` and a verified factor, and writes once per factor. It can miss a second factor (C3).

## Confirmed vulnerabilities

1. **Medium: `supabase/migrations/20261129215621_admin_two_step.sql:30-31` with `src/lib/auth/session.ts:30`: an `aal2` token outlives the reset and can create access that survives it.**
   - `is_admin()` trusts only the token claim: `coalesce((select auth.jwt() ->> 'aal'), 'aal1') = 'aal2'`.
   - `getClaims()` checks an asymmetrically signed token locally against the JWKS and never asks Supabase Auth; the local JWKS is ES256.
   - What an attacker does: with a stolen `aal2` cookie or token, they keep full admin rights for up to an hour after `api.end_user_sessions`. In that hour they can call `createStaffUser` (`src/lib/admin/actions.ts:192`, gated only by `requireAdmin`) to create a new admin with a temporary password they know, and that admin survives the reset.
   - The spec accepts that "the token stays valid"; this consequence is not recorded.
   - Fix: in `private.is_admin()`, also require `exists (select 1 from auth.sessions s where s.id = nullif(auth.jwt() ->> 'session_id', '')::uuid and s.aal = 'aal2' and (s.not_after is null or s.not_after > now()))`, so a deleted session loses admin rights on the next request. Optionally, for admins, also confirm the session with Supabase Auth in the app (`getUser`). Until then, record in the tracker that the runbook after a compromise is "disable the staff row first" (`current_staff()` checks `disabled_at` on every request), then reset.
2. **Low: `supabase/migrations/20261007081036_staff_auth.sql:432-435` with `:260-264`: an `aal1` admin can change their own display name and phone through the Data API.**
   - The `staff_members_update` policy passes on `user_id = (select private.my_user_id())`, which ignores `aal`. The guard lets a `'user'` caller change `display_name` and `phone`.
   - What an attacker does: knowing only the password of an admin who has an authenticator, they PATCH `staff_members` directly and skip the app gate. Phone changes are not audited (`:402` audits only `display_name, disabled_at, disabled_reason, password_issued_at`). AC-1 says this is gated in the app, but that gate covers only server actions.
   - Fix: in `guard_staff_members`, refuse UPDATE when `old.role = 'admin'`, `aal` is not `aal2`, and a verified factor exists. Add `phone` to the audited columns.
3. **Low: `supabase/migrations/20261129215621_admin_two_step.sql:54-60`: the setup audit records only the most recently used factor.**
   - It picks one row with `order by f.updated_at desc ... limit 1`, and Supabase updates `updated_at` on every challenge (locally `updated_at 23:14:58.162` against `last_challenged_at 23:14:58.152`).
   - What an attacker does: from a stolen `aal2` session, they add a second TOTP factor directly through Supabase Auth. If the real admin's factor is challenged before the next admin page load, the second factor is never audited.
   - Nothing in the database enforces one verified factor per admin. The local cap is 2 (`config.toml:303`); the cloud default is 10.
   - Fix: insert one entry for each verified factor that has none yet. Better: refuse admin rights when more than one verified TOTP factor exists, or tie the session to its factor through `auth.sessions.factor_id`.

## Likely issues (needs a test to confirm)

1. **High if true: `src/app/[locale]/(staff)/account/two-step/two-step-form.tsx:81-86`: a pending factor can survive setup.**
   - Setup removes unverified factors *before* it enrolls (lines 51-56), but not after a successful verify.
   - What an attacker does: knowing the password, they enroll a second pending factor P during the admin's setup window (between the admin's enroll and verify). If Supabase lets an `aal1` session verify P after the admin's factor F is verified, they can reach `aal2` at any later time.
   - AC-0 tested only *new* enrollment at `aal1`. The slice review independently found the same gap (one verified factor per admin is unproved).
   - Test: enroll P and F at `aal1`, verify F, then try to verify P from a new `aal1` session.
   - Fix (cheap, worth doing anyway): after a successful setup verify, unenroll every other factor (allowed at `aal2`). Pair it with the "more than one verified factor" refusal in C3.
2. **Medium: the per-IP code rate limit is weaker than the spec's "slowly".**
   - Codes are 6 digits, and Supabase likely accepts ±1 time step, so about 3 codes are valid at once.
   - At 15 verifies per minute per IP, one IP has roughly a 6.5 % chance per day. 100 addresses (one IPv6 /64, if the limit keys on the exact address) would succeed in about 4 hours on average.
   - Failed attempts are never audited or alerted, and the attacker already needs the password.
   - Test: Supabase's time skew setting, and how the cloud keys the limit (forwarded header, IPv6 granularity).
   - Fix (later): count `auth.mfa_challenges` without `verified_at` per factor (trigger or cron), then disable the admin and alert after N failures; or use an MFA verification hook.
3. **Medium if true: a password or email change at `aal1` is unproved.** `updateUser` (password or email) at `aal1` for a user with a verified factor is not covered by AC-0. Supabase is expected to refuse it with `insufficient_aal`; if it does not, an attacker with only the password can lock the admin out. Add it to the platform spec.
4. **Cloud parity is unchecked (owner step S16).**
   - Can `postgres` `delete from auth.sessions` and read `auth.mfa_factors` on the cloud project?
   - The cloud factor cap, the TOTP switches, and `jwt_expiry`.
   - The JWT signing key type, which decides whether the app side of C1 applies there.

## Missing guardrails

- **The reset neither changes the password nor sets the password mark.** After a compromise, whoever knows the password wins the setup race again (AC-9). Add a temporary-password option to the script, or document "disable the staff row first".
- **An `aal2` session never expires.** There is no timebox or inactivity timeout (`config.toml:274-278` commented out; Free plan). Database option: `is_admin` requires the token's `amr` TOTP timestamp to be within N hours.
- **The reset audit entry records nothing real** (`admin_two_step.sql:144-146`): fixed `{"factors":0,"sessions":0}`, `old_value` null, null actor. Pass in the counts actually removed.
- **Test gaps**: no pgTAP case for storage policies at `aal1` (the probe confirms they refuse); no test that a live `aal2` token still works after a reset (which would document C1).

## Checked and sound

- `is_admin()` needs `aal2`. Every admin policy, both storage buckets (`media`, `verification`), `api.admin_*`, and the security-invoker `public.admin_*` RPCs refuse `aal1` (probe).
- No views. RLS is on for all 21 public tables. No realtime publications. `pg_graphql` is not installed locally.
- Grants (checked live): `record_two_step_enrolled` → `authenticated` only; `end_user_sessions` and `record_two_step_reset` → `service_role` only; `assert_admin_login` → nobody.
- Every admin server action calls `requireAdmin` first, and every admin `page.tsx` calls `requireStaffPage`; there are no admin route handlers. `checkAccess` asks for the code before the password mark when a factor exists.
- `aal` is read from `getClaims()` (a verified signature, not a decoded cookie). When the authenticator lookup gets a 4xx, `getStaffSession` treats the user as signed out (fails closed).
- The setup key and QR code are fetched in the browser and never put in the HTML.
  - The page is `no-store`, `noindex`, and a staff path, so PostHog and Sentry replay stay off.
  - The key block is `ph-no-capture` / `data-ph-mask`, and Sentry blocks media by default.
  - The QR code is an `<img>` with an encoded data URL checked to start with `<svg`; nothing is inserted as raw HTML (rule 11).
- The code is checked as exactly 6 digits and sent only to Supabase Auth. The redirect after it is always `/admin`, so there is no open redirect. `recordTwoStepSetup` takes no input.
- Logs carry error codes only (`two-step-audit.ts`, `session.ts:50-55`). The reset script prints the host, the email, and counts only.
- The reset script lists every factor through the admin API (unverified included) and deletes each. It prints the target host before the `--production` check (`checkTarget` with `LOCAL_HOSTS`) and refuses unknown emails and non-admins. The audit function refuses while any factor or session is left.
- Seeded fixed key: `readLocalSupabase` → `assertLocalUrl`, and `db query --local`. The user id is checked by a regex before the SQL is built. Nothing under `src` imports the key, and the e2e wrapper runs locally only.
- `e2e/support/totp.ts` and `staff.ts` are test code only; the lock file in the temp folder is harmless.
- `config.toml`: TOTP on, phone and WebAuthn off, factor cap 2.
- `src/proxy.ts`: both regexes are anchored with `(\/|$)`; the `/ar` redirect is a same-origin path slice.

## Severity summary for the owner

| Item | Severity | Before merge? |
|---|---|---|
| L1 pending factor survives setup | High if true | **Yes**: add the test; unenroll other factors after verify |
| C1 `aal2` token outlives reset (durable admin creation) | Medium | Recommended: the `auth.sessions` check in `is_admin()`. If deferred, record the "disable first" runbook and the accepted risk |
| C2 `aal1` admin edits own name and phone by Data API; phone not audited | Low | Can wait |
| C3 setup audit covers one factor; no database cap on verified factors | Low | Fold into the L1 fix |
| L2 per-IP code rate limit | Medium (needs the password first) | Later: failure counting and alert |
| L3 password or email change at `aal1` | Medium if true | Add to the platform spec with L1 |
| L4 cloud parity | — | Owner step S16 dry run |
