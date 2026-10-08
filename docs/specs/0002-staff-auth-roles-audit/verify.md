# Verify: staff sign in, roles, and the audit log · spec 0002 · updated 2026-10-07
_Steps derived from spec 0002 acceptance criteria and its Value sourcing table. `/check verify` runs these; `/test` locks the durable ones. Run locally after `npm run db:start`, `npm run db:env`, `npm run db:seed` (it prints the local passwords), `npm run dev`._

## Commands
- [ ] `npm run test:db` → 94 pgTAP checks pass (RLS matrix, guards, audit rules, last admin lock) → AC-10, AC-11, AC-12
- [ ] `npm test` → all unit tests pass (access rules, schemas, temporary password, paging, audit format, proxy, PII) → AC-2, AC-4, AC-5, AC-8, AC-13, AC-14, AC-16, AC-18
- [ ] `npm run test:e2e` → 10 journeys pass at 390px (admin sign in, wrong password, agency first sign in, disabled agency, Arabic portal, role redirects, smoke) → AC-1, AC-2, AC-4, AC-6, AC-8, AC-9, AC-14, AC-17
- [ ] `npx supabase db advisors --local --type all` → no security findings → AC-11
- [ ] POST `/auth/v1/signup` with the publishable key (local, then cloud after the owner turns sign up off) → `422 signup_disabled`; record the cloud result in `context/progress-tracker.md` → AC-3
- [ ] `npm run admin:create -- --env <file with a cloud URL> --email x@y.z --name X` (no `--production`) → prints the host, refuses with `production_not_confirmed`, creates nothing → AC-15
- [ ] `npm run admin:create` against local → prints the host and a 16 character password once; newest audit row is `staff.created` with actor role `system`; running it again → `email_in_use` → AC-15, AC-12

## UI / manual
- [ ] Visit `/admin` and `/portal` signed out → `/login`; `/ar/portal` → `/ar/login`; no `?redirect=` parameter → AC-4
- [ ] `/login`: wrong password, and an unknown email → the same message "That email and password don't match…" → AC-2
- [ ] Sign in as the seeded admin from `/ar/login` → lands on `/admin/agencies` in English → AC-1, AC-14
- [ ] Admin opens `/portal` → `/admin/agencies`; agency user opens `/admin/staff` → `/portal` → AC-1
- [ ] `/ar/admin/audit?entityType=staff` → `/admin/audit?entityType=staff` → AC-14
- [ ] New agency: typing "Nile Sunset Tours" fills the web address `nile-sunset-tours`; an existing slug → "Another agency already uses that web address"; slug `Bad Slug` → slug error; the slug cannot be edited afterwards → AC-5
- [ ] Create the agency's login (Staff page, preselected from "Create its login") → a 16 character password without `0 O 1 l I`, shown once in a box with `data-ph-mask` + `ph-no-capture`; reloading the page doesn't show it again → AC-6, AC-16
- [ ] Try a second login for the same agency, and a login for a disabled agency → refused (`agency_has_login`, `agency_disabled`) and no new auth user exists → AC-6
- [ ] Sign in as that agency → forced to `/account/password`; `/portal` keeps redirecting there; same password as current → refused; 11 characters → refused; wrong current password → refused; a valid change → `/portal` → AC-8
- [ ] Staff page → "Issue temporary password" on any user → shown once; that user is forced to the password page again; audit row `staff.password_issued` contains no password → AC-7, AC-12
- [ ] Disable an agency without a reason → error; without ticking the box → error; with both → "Agency disabled"; its signed in user's next page load → `/access-disabled` (generic text, sign out only); signing in again → "Access to this account is disabled" → AC-9, AC-4
- [ ] Disable the same agency again (form resubmitted, or after a `ban_sync_failed`) → "already disabled… now in sync", no second `agency.disabled` audit row → AC-9
- [ ] Re enable the agency → its login can sign in again, unless that user is disabled on their own → AC-9
- [ ] Try to disable yourself → refused; with exactly two admins, each disabling the other at the same moment → one is refused (`last_admin`) → AC-10
- [ ] Enable an agency user whose agency is disabled → "That agency is disabled. Enable it first." → AC-10
- [ ] Audit log: newest first, 50 per page with numbered pages, filter Agencies / Staff accounts, actor display names (or `system`), each changed field old → new, Cairo time → AC-13
- [ ] Portal in Arabic (`/ar/portal`): right to left; header shows the Arabic agency name when set, otherwise the English one; display name, change password, sign out, empty dashboard message; edit own name and phone (bad phone → field error) → AC-14, AC-11
- [ ] Page source of login, admin, portal, account, access disabled → `<meta name="robots" content="noindex, nofollow, nocache">` → AC-17
- [ ] On a staff page, `posthog.sessionRecordingStarted()` is false and no Sentry replay runs; navigating to a staff page from `/` stops a running recording → AC-16

## Value sourcing
- [ ] `/[locale]/staff` redirect target comes from the RLS readable `staff_members.role`: change nothing but the role column in the DB (as owner) for a test user → their next `/staff` visit follows the new role; locale follows the route (`/ar/staff` → `/ar/portal`)
- [ ] Access disabled comes from "no readable active staff row": delete the row, set `disabled_at`, or disable the agency, in turn → each gives `/access-disabled`
- [ ] Forced password page comes from `must_change_password`: set it true for a user → next page load goes to `/account/password`
- [ ] Portal agency name: with `name_ar` set → Arabic name on `/ar/portal`, English name on `/portal`; with `name_ar` empty → English name on both
- [ ] Temporary password: 500 generated samples are 16 characters, alphabet without `0 O 1 l I`, each with lowercase, uppercase, digit (unit test); never present in logs, PostHog, Sentry, or `audit_log`
- [ ] Current password check uses a non persisting client: after a password change, the user's session list (`auth.sessions`) has no extra session left from the check
- [ ] Clearing the mark uses the secret key: an admin session or the user's own session trying `must_change_password = false` → `forbidden_column`
- [ ] Audit actor and role: an admin change → their user id and `admin`; an agency user's own name edit → `agency`; a secret key script → empty actor and `system`
- [ ] Audit page time: an entry at `10:05Z` on 2026-10-07 shows `13:05` (Cairo summer time); one in January shows UTC+2
- [ ] Lists order: newest `created_at` first; audit by `occurred_at desc, id desc`; `?page=0`, `?page=abc` → page 1; totals match `select count(*)`
- [ ] Ban target: disabling an agency bans its single login (if any); disabling a staff user bans that user only
- [ ] `admin:create` target comes from the `--env` file only, not the shell environment: a file with a local URL creates locally even if the shell has cloud values

## Acceptance-criteria coverage
- AC-1 e2e role journeys, manual sign in steps · AC-2 e2e wrong password, unit `mapSignInError` · AC-3 signup probe (local done; cloud pending owner) · AC-4 e2e redirects, unit `staffPageRedirect`, pgTAP inactive users · AC-5 e2e slug prefill, unit `createAgencySchema`, pgTAP slug checks · AC-6 e2e first sign in, pgTAP one login · AC-7 manual issue password, pgTAP mark rules · AC-8 e2e forced change, unit `checkAccess` · AC-9 e2e disabled agency, manual retry · AC-10 pgTAP guards + lock · AC-11 pgTAP RLS matrix · AC-12 pgTAP audit rules · AC-13 manual audit page, unit paging/format · AC-14 e2e Arabic portal, proxy tests · AC-15 unit `admin:create` + local run · AC-16 unit PII scrubber, manual recording check · AC-17 e2e robots meta · AC-18 unit `checkAccess`, every action calls `requireStaff`/`requireAdmin` first
