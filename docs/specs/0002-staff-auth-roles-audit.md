# 0002. Staff sign in, roles, and the audit log

**Date**: 2026-09-27
**Status**: Accepted (ratified by owner 2026-09-27)

## Summary

Your internal team (admins) and each tourism agency get their own login, and every screen they see is limited to what their role allows. Who is an admin and which agency a login belongs to is stored in one database table, and the database itself refuses anything a role may not do, so a disabled agency loses access on its very next click. This position also sets up the audit log (a permanent record of who changed what), which every later position reuses. Email based invites and self service password reset wait for position 05, when email sending exists; until then admins hand out temporary passwords.

## Context

> ⚠️ Premise note: this position carries two decisions that later positions depend on: the staff access model (roles, sign in, disabling) and the audit log pattern (rule 7), which is cross cutting. They stay in one spec because position 01 is where both are first built and tested, but every later spec should reference the audit pattern defined here instead of redefining it. Two parts the brief expects are deliberately split out: email invites and self service reset (position 05, they need Resend and a domain) and admin two step login (before gate G2).

The pilot has two kinds of logged in people (brief §23 to §25): the internal team, who control everything, and agency staff, who manage their own inventory and see their own bookings. Tourists never log in. Agencies are onboarded by hand: an admin creates the agency and its login, then sends the credentials over WhatsApp. Brief §24 also lists "approve" and "suspend" for agencies; those are verification statuses owned by position 08 and do not affect login.

Forces:
- **Rule 3 (private data stays private, enforced by RLS).** An agency must never read another agency's data, and access checks cannot live only in page code. The database has to know who the caller is and what they may touch.
- **Disabling must be immediate.** Brief §24 lets admins disable agencies. A disabled agency still editing inventory for an hour would break trust and could affect real bookings.
- **Rule 7 (audit in the same transaction).** Access changes are exactly the kind of change the pilot must be able to reconstruct later ("who disabled this agency, and when?"). A log written by page code can be skipped by a bug; a log written by the database cannot.
- **No email yet.** Supabase's built in email only delivers to members of your Supabase organization, so any invite or reset email to an agency fails until Resend is connected (position 05).
- **Supabase specifics** (from the vendored `supabase` skill): authorization must never read `user_metadata` (users can edit it); disabling a user does not end existing access tokens; `SECURITY DEFINER` functions in `public` are callable by anyone; admins and agency users share the same database role (`authenticated`), so column privileges alone cannot tell them apart.
- **Timeline.** Launch is October 21, 2026 (moved from October 7); this slice must stay thin enough to leave room for inventory and payments.

## Requirements

**User stories**:
- As an admin, I want to create an agency and its single login with a temporary password, so I can onboard agencies by hand and send them credentials over WhatsApp.
- As an admin, I want to disable an agency or a staff user and have it take effect immediately, so a problem agency cannot keep changing data.
- As an admin, I want to see who changed which agency or staff account and when, so I can explain what happened during the pilot.
- As an agency user, I want to sign in (in English or Arabic), set my own password, and reach my portal, so I can manage my trips once those screens exist.

**Acceptance criteria**:
- **AC-1**: Staff sign in with email and password at `/login` (English) or `/ar/login` (Arabic). Sign in runs in the browser against Supabase Auth (so its rate limits apply per visitor); the server then sends admins to `/admin` and agency users to `/portal`, or `/ar/portal` when they signed in from the Arabic page. A signed in user opening the other role's area is redirected to their own home.
- **AC-2**: A wrong email or password shows one generic message that never reveals whether the email exists. A banned (disabled) account shows the "access disabled" message. Supabase Auth's sign in rate limits stay on.
- **AC-3**: Public sign up is off. Locally, `[auth] enable_signup = false` in `supabase/config.toml`; in the cloud project the owner turns it off in the dashboard, and a sign up attempt with the publishable key returning `signup_disabled` is recorded in `context/progress-tracker.md`. `supabase config push` is never run.
- **AC-4**: A signed in user with no active staff record (no row, the user is disabled, or their agency is disabled) receives no staff data from the database and sees `/[locale]/access-disabled`: one generic message and a sign out button, no reason, no contact details. Anonymous visitors to `/admin` or `/portal` are redirected to the login page in the matching language, with no return to parameter.
- **AC-5**: An admin can create an agency with a slug (typed by the admin, prefilled from the name, trimmed and lowercased on the server, unique, lowercase letters, digits and single hyphens, max 60 characters), a name (required, max 120) and an optional Arabic name (max 120). The slug cannot change after creation.
- **AC-6**: An admin can create the agency's one login (email, display name, optional phone). The system generates a 16 character temporary password, shows it to the admin exactly once, and marks the account "must change password". Creating a second login for the same agency, or a login for a disabled agency, is refused before any auth user is created; if saving the staff record fails after the auth user was created, that auth user is deleted.
- **AC-7**: An admin can create another admin the same way, and can issue a new temporary password to any staff user (shown once, "must change password" set again, recorded as `staff.password_issued` in the audit log without the password).
- **AC-8**: A user marked "must change password" is sent to `/[locale]/account/password` before any other staff page loads, and every other staff action is refused while the mark is set. Changing the password requires the current password; the new one must differ from it and be 12 to 72 characters. After a successful change the mark is cleared. Admins and agency users can also change their password there at any time.
- **AC-9**: An admin can disable an agency after entering a required reason and confirming. From the agency user's next request, the database returns none of their staff data, and after the change is saved their auth user is banned so sign in and token refresh fail. Re enabling the agency lifts the ban unless the user is disabled on their own. If the ban call fails, the action reports `ban_sync_failed` and running it again finishes the job without a second audit entry.
- **AC-10**: An admin can disable or re enable a staff user (reason required on disable). The database refuses: an admin disabling themself, disabling the last active admin (safe when two admins act at the same time), and enabling an agency user whose agency is disabled. Role, agency, email, and slug never change after creation.
- **AC-11**: Row level security: admins read and write all agencies and staff records; an agency user reads only their own agency row and their own staff row, and may change only their own display name and phone (a database guard rejects any other column change by a non admin); anonymous callers get nothing (an empty result or a permission error); the audit log is readable by admins only; no role (including the service role) can insert, update, delete, or truncate audit entries directly.
- **AC-12**: Audited changes write exactly one entry each, in the same transaction, recording time, actor, actor role, action, entity, and the old and new values of the changed audited fields: `agency.created`, `agency.renamed`, `agency.disabled`, `agency.enabled`, `agency.updated`, `staff.created`, `staff.disabled`, `staff.enabled`, `staff.password_issued`, `staff.updated`, `staff.deleted`. A change that fails, or that touches no audited field, writes no entry. Changes made with the secret key (scripts) are recorded with actor role `system`.
- **AC-13**: The admin audit log page lists entries newest first, 50 per page (numbered pages), filterable by entity type (agency, staff), showing the actor's display name (or `system`), the entity, each changed field's old and new value, and the time in Cairo time.
- **AC-14**: The agency portal shell (English and Arabic, right to left in Arabic) shows the agency name (the Arabic name on `/ar` pages when set, otherwise the name), the user's display name, change password, sign out, and an empty dashboard message. The admin shell is English only (`/ar/admin` redirects to `/admin`) and links to Agencies, Staff, Audit log, and change password.
- **AC-15**: The first admin is created with `npm run admin:create -- --env <env file> --email <email> --name <name>`, run by the owner. The script prints the target Supabase host, requires `--production` when the host is not local, prints the temporary password once, and writes an audit entry with actor role `system`.
- **AC-16**: Temporary passwords never appear in logs, analytics events, audit entries, error reports, or session recordings. Session recording is off on all staff pages, and the temporary password, staff email, and phone are masked and excluded from analytics capture. A staff user's phone is visible only to admins and to that user.
- **AC-17**: Login, admin, portal, account, and access disabled pages send a `noindex` robots directive.
- **AC-18**: Every staff server action checks the caller's active staff record in the database before doing anything, including before any call that uses the secret key.

## Options considered

The load bearing choice is where roles and agency membership live, because every RLS policy in later positions calls into it.

### Option 1: Staff table plus database helper functions
A `staff_members` table holds role, agency, and disabled state. Small helper functions in a private schema (`is_admin()`, `my_agency_id()`) read it for the current user, and RLS policies call them.
**Pros**: always fresh, so disabling works on the very next request; one place to query and audit; nothing an end user can edit.
**Cons**: one small lookup per policy check (cached per statement); helpers must be kept out of the exposed schema.

### Option 2: Table plus role copied into the access token
The same table, but a Supabase custom access token hook copies role and agency into the JWT, and policies read the token.
**Pros**: no lookup during queries.
**Cons**: a disabled user keeps working until the token expires (up to an hour); more moving parts (the hook) to deploy and test.

### Option 3: Role on the auth user's app_metadata
No table; role and agency stored on the Supabase auth user.
**Pros**: least code.
**Cons**: same staleness as option 2, awkward to list and audit, and invites the `user_metadata` mistake the Supabase checklist warns about.

## Decision

**Chosen option**: Option 1: Staff table plus database helper functions

Roles, agency membership, and disabled state live in `staff_members`, read by private helper functions that every RLS policy uses; access changes are audited by database triggers into one generic `audit_log` table.

**Implementation skills**: `supabase` (`supabase/agent-skills`, `.claude/skills/supabase/`) · `supabase-postgres-best-practices` (`supabase/agent-skills`, `.claude/skills/supabase-postgres-best-practices/`)

## Rationale

Immediate disabling (a force above) rules out anything token based as the source of truth: options 2 and 3 leave a window of up to an hour. Checking a table on each request costs a lookup that is negligible at pilot scale (dozens of staff), and wrapping the helpers in `(select ...)` lets Postgres evaluate them once per statement. The table also makes access changes ordinary row changes, so the same trigger that audits them works for every later entity (trips, inventory, bookings) without new patterns.

Temporary passwords, not email, are the onboarding path for now because Supabase's built in email cannot reach agencies. Admin created accounts are confirmed at creation, and the "must change password" mark forces a personal password at first sign in. An unused temporary password stays valid until used, so admins should issue a fresh one if an agency never signs in.

Decisions made while writing and in the cross check (recommendations, runner up in brackets):
- **Disabling blocks in two layers**: the database helpers stop returning data immediately, and the auth user's ban is re synced from the database's effective access after every change [signing out sessions only: needs each session's token, which the admin does not have].
- **Admin writes use the admin's own session** so audit entries name the real actor; the secret key is used only where Supabase requires it (creating and deleting auth users, setting passwords, banning, clearing the password mark) [doing everything with the secret key: every audit entry would say `system`].
- **Guardrails live in the database** (triggers), with matching checks in the UI for friendly messages [UI only: bypassable by any direct API call].
- **Browser side sign in** so Supabase Auth rate limits apply per visitor, not to Vercel's shared address [server action plus Turnstile: another service to run].
- **Role, agency, email, and slug are fixed after creation**; to change a role, disable the account and create a new one [a role change action: last admin and agency reassignment edge cases for a need the pilot does not have].
- **Admin screens under `/[locale]/admin`** with an Arabic to English redirect, so one routing setup serves both [a separate root layout outside locale routing].
- **Test and seed accounts come from scripts** using the Supabase admin API [SQL inserts into `auth.users`: brittle across Supabase versions].

## Feature design

**Data model sketch**:

| Table | Column | Type | Rules |
|---|---|---|---|
| `agencies` | `id` | uuid | primary key, generated |
| | `slug` | text | required, unique, `^[a-z0-9]+(-[a-z0-9]+)*$`, max 60, fixed after creation |
| | `name` | text | required, max 120 |
| | `name_ar` | text | optional, max 120 |
| | `disabled_at` | timestamptz | empty means active |
| | `disabled_reason` | text | max 500; set exactly when `disabled_at` is set (check) |
| | `created_at`, `updated_at` | timestamptz | set by the database |
| | `created_by` | uuid | default `auth.uid()`, no foreign key; empty for `system` |
| `staff_members` | `user_id` | uuid | primary key, references `auth.users(id)` on delete cascade |
| | `role` | text | `admin` or `agency`, fixed after creation |
| | `agency_id` | uuid | references `agencies(id)` on delete restrict, **unique**; required when role is `agency`, empty when `admin` (check); fixed after creation |
| | `email` | text | required, lowercased, unique, fixed after creation (PII) |
| | `display_name` | text | required, max 80 |
| | `phone` | text | optional, digits, spaces and a leading `+`, 8 to 20 characters (PII) |
| | `must_change_password` | boolean | required, default true |
| | `password_issued_at` | timestamptz | set when an admin issues a temporary password |
| | `disabled_at`, `disabled_reason` | timestamptz, text | same rules as agencies |
| | `created_at`, `updated_at`, `created_by` | | as agencies |
| `audit_log` | `id` | bigint | primary key, identity |
| | `occurred_at` | timestamptz | default now |
| | `actor_user_id` | uuid | empty for `system`; no foreign key (entries outlive users) |
| | `actor_role` | text | `admin`, `agency`, or `system` |
| | `action` | text | see audit rules below |
| | `entity_type`, `entity_id` | text | `agency` or `staff`, and the row id |
| | `old_value`, `new_value` | jsonb | only the changed audited fields |

Indexes: `audit_log (occurred_at desc, id desc)`, `audit_log (entity_type, entity_id, occurred_at desc)`; `staff_members (agency_id)` and `(email)` are covered by their unique constraints.

**Audit rules** (one generic trigger function `private.audit_row_change(entity_type, audited_columns)`, reused by every later position):
- Audited columns: agencies `name`, `name_ar`, `disabled_at`, `disabled_reason`; staff `display_name`, `disabled_at`, `disabled_reason`, `password_issued_at` (not `phone`, not `must_change_password`).
- INSERT → `<entity>.created`; DELETE → `<entity>.deleted`.
- UPDATE, first match wins: `disabled_at` went from empty to set → `.disabled`; set to empty → `.enabled`; `password_issued_at` changed → `staff.password_issued`; `name` or `name_ar` changed → `agency.renamed`; any other audited change → `.updated`; no audited change → no entry.
- Actor: `auth.uid()`; actor role from that user's staff row, or `system` when there is no user. Server actions never combine a state change and a field edit in one statement.
- `audit_log` privileges: all revoked from `anon`, `authenticated`, and `service_role`, except `select` for `authenticated` (RLS limits it to admins); a `before update or delete or truncate` trigger raises. Only the trigger function (security definer) inserts.

**Private schema** (not exposed through the API): `private.current_staff()` returns the caller's staff row only when the user and their agency are both active; `private.is_admin()` and `private.my_agency_id()` build on it. All are `security definer` with an empty `search_path`; `usage` on the schema and `execute` on the functions are granted to `authenticated` only (`execute` revoked from `public`). Every policy is `to authenticated`. The app reads the caller's own `staff_members` row (with the agency joined) through RLS instead of calling the helpers.

**Guard triggers** (before insert or update or delete on `staff_members`, before update on `agencies`):
- Non admin callers may change only `display_name` and `phone` on their own row; the service role may also change `must_change_password`.
- `role`, `agency_id`, `email`, `user_id`, and `slug` never change.
- Last active admin and self disable checks take `pg_advisory_xact_lock` on a fixed key before counting, so two admins acting at once cannot both pass.
- Enabling an agency user whose agency is disabled is refused.

**State transitions**:
- Agency: `active` ⇄ `disabled` (admin only, reason required; enabling clears the reason; disabling an already disabled agency is refused with `already_disabled`).
- Staff user: `active` ⇄ `disabled` (same rules). `must_change_password`: true at creation and when a temporary password is issued; false after the user sets their own password.
- Effective access = user active AND (role `admin` OR agency active). The auth ban always mirrors effective access.

**API surface** (server actions and pages; inputs parsed with Zod; expected failures returned as `{ ok: false, code }`; every action first runs a database checked `requireAdmin` or `requireStaff`, and staff actions other than the password change are refused while `must_change_password` is set):

| Action / page | Kind | Key inputs | Key outputs | Auth | Key errors |
|---|---|---|---|---|---|
| login form | browser, Supabase Auth | email, password | session cookie, then navigate to `/[locale]/staff` | public | `invalid_credentials` (generic), `access_disabled` (auth code `user_banned`), `rate_limited` |
| `/[locale]/staff` | page | none | redirect to the role's home | staff | redirect to access disabled |
| `signOut` | action | none | redirect to `/[locale]/login` | staff | none |
| `changeOwnPassword` | action | currentPassword, newPassword (12 to 72) | clears `must_change_password` | staff | `wrong_current_password`, `same_as_current`, `weak_password` |
| `updateOwnProfile` | action | displayName, phone (opt) | updated row | staff (own row) | `invalid_phone` |
| `createAgency` | action | slug, name, nameAr (opt) | agency id | admin | `slug_taken` (Postgres 23505), `invalid_slug` |
| `updateAgency` | action | id, name, nameAr | updated row | admin | `not_found` |
| `setAgencyDisabled` | action | id, disabled, reason (when disabling) | new state | admin | `reason_required`, `already_disabled`, `ban_sync_failed` |
| `createStaffUser` | action | role, email, displayName, phone (opt), agencyId (agency role) | user id, temporary password (once) | admin | `email_in_use`, `agency_has_login`, `agency_disabled` |
| `issueTemporaryPassword` | action | userId | temporary password (once) | admin | `not_found` |
| `setStaffDisabled` | action | userId, disabled, reason | new state | admin | `cannot_disable_self`, `last_admin`, `agency_disabled`, `already_disabled`, `ban_sync_failed` |
| `/admin/agencies`, `/admin/staff`, `/admin/audit` | pages | `?page=N`, `entityType` (audit) | 50 per page lists | admin | none |
| `/[locale]/portal` | page | locale | shell with agency and user names | active agency user | redirect when disabled |
| `/[locale]/access-disabled`, `/[locale]/account/password` | pages | locale | message, password form | signed in | none |
| `npm run admin:create` | script | `--env`, `--email`, `--name`, `--production` | temporary password (once) | secret key | `email_in_use`, `production_not_confirmed` |
| `npm run db:seed` | script | none (local only) | admin, agency, agency user | secret key | refuses a non local URL |

Ordering inside `createStaffUser`: check preconditions with the admin's session (agency exists, active, has no login; email not used) → create the confirmed auth user with the secret key → insert the staff row with the admin's session (audit names the admin) → on insert failure delete the auth user and return the error. After any access change: commit, then read effective access and set the ban (`ban_duration` `876000h` when inactive, `none` when active); a request for the state that already holds writes nothing and only re syncs the ban.

**Value sourcing**:

| Action | Value produced / displayed | Source |
|---|---|---|
| `/[locale]/staff` | where to redirect | the caller's `staff_members.role` read under RLS; locale from the route |
| any staff page | whether to show access disabled | no readable active staff row (no row, `disabled_at` set, or agency `disabled_at` set) |
| any staff page | force the password page | `staff_members.must_change_password` |
| `/portal` | agency name | `agencies.name_ar` when locale is `ar` and set, else `agencies.name` |
| `createStaffUser`, `issueTemporaryPassword` | temporary password | server generated with `crypto.randomInt` from an alphabet without `0 O 1 l I`, 16 characters with at least one lowercase, uppercase, and digit; returned once, never stored or logged |
| `changeOwnPassword` | whether the current password is right | a sign in check on a non persisting client in `src/lib/supabase/` |
| `changeOwnPassword` | cleared password mark | the secret key client, after Supabase Auth accepts the new password |
| audit trigger | actor, actor role, action, old and new values | `auth.uid()` and that user's role (`system` when empty); the audit rules above |
| `/admin/audit` | actor name, time | `staff_members.display_name` for `actor_user_id` (else `system` or a short id); `occurred_at` shown in `Africa/Cairo` |
| lists | order and page | `created_at desc` (audit: `occurred_at desc, id desc`); offset from `?page=N`, total from an exact count |
| `setAgencyDisabled`, `setStaffDisabled` | which auth user to ban or unban | the affected `staff_members.user_id` (for an agency, its single login if any) |
| `admin:create` | target project | the env file passed with `--env`; host printed; `--production` required when not local |

**Key invariants**:
- An agency has at most one login; an admin has no agency; an agency user always has one (DB constraints).
- A disabled agency or user receives no staff data from the database (RLS via `private.current_staff()`); the auth ban mirrors effective access.
- At least one active admin always exists; an admin cannot disable themself; an agency user cannot be enabled while their agency is disabled; role, agency, email, and slug never change (DB triggers).
- Every audited change writes exactly one entry in the same transaction; nobody can insert, update, delete, or truncate audit entries directly.
- Public sign up is disabled; authorization never reads `user_metadata`.

**Security model**:
- **Anonymous**: no access to any of the three tables.
- **Admin** (active): read and write all agencies and staff records within the guard rules; read the audit log.
- **Agency user** (active, agency active): read own agency row and own staff row; change only own `display_name` and `phone`; no audit log access.
- **Secret key** (server only, rule 4): creating and deleting auth users, setting passwords, banning and unbanning, clearing `must_change_password`; plus the owner's `admin:create` script and the local seed script, which are documented exceptions to the rule 4 lint rule (plain Node cannot load `server-only`). The seed script refuses any non local Supabase URL.
- **PII**: staff email and phone are visible to admins and the user only; never sent to logs, analytics, Sentry, or session recordings (rule 3; the PII scrubber gains `password`).
- **Sessions**: Supabase defaults (short lived access token, refreshed in `proxy.ts`). A still valid token of a disabled user gets no data and cannot run any action, because every action checks the database first.
- **Rate limits**: sign in uses Supabase Auth's per visitor limits. Admin actions have none in this position (admin only, pilot scale; open question Q23 applies from position 04).

**Configuration required**: no new environment variables (uses the existing Supabase URL, publishable key, and secret key). Local `supabase/config.toml`: `[auth] enable_signup = false`, `minimum_password_length = 12`. Cloud (owner, dashboard): sign up off, minimum password length 12, verified as in AC-3.

**Critical test scenarios**:
- Happy path: admin creates an agency and its login, the agency user signs in with the temporary password, is forced to set a new one, then lands on the portal, verifies AC-5, AC-6, AC-8, AC-1, AC-14
- Failure case: an agency is disabled while its user is signed in; the next request shows access disabled, sign in and refresh fail, and exactly one `agency.disabled` entry exists; a failed ban reports `ban_sync_failed` and a retry fixes it, verifies AC-9, AC-12
- Auth/permission: agency A's user reads agency B's row, the staff list, and the audit log and gets nothing; tries to set their own role to admin and is refused; nobody can alter or truncate the audit log, verifies AC-11
- Guardrail: two admins disable each other at the same time and one is refused; disabling yourself is refused even through a direct API call, verifies AC-10

## Build plan

Tracer bullet: the first thread runs from the migration through sign in to a role gated page, then each admin capability thickens it. Risky paths are tests first (`context/code-standards.md`).

1. Write pgTAP tests first for the RLS matrix, guard triggers (including the concurrent last admin case), audit rules and immutability; then the migration (`npx supabase migration new staff_auth`) with the three tables, private helpers and grants, RLS policies, guard triggers, and the generic audit trigger, until the tests pass. Satisfies **AC-10**, **AC-11**, **AC-12**
2. Auth settings in `supabase/config.toml` and the local seed script (`npm run db:seed`, admin API, refuses non local URLs). Satisfies **AC-3**
3. Staff session helpers (`src/lib/auth/`): the caller's active staff row, `requireAdmin` and `requireStaff` (database checked, password mark aware), role home redirects, with unit tests. Satisfies **AC-4**, **AC-18**
4. Login page (English and Arabic, browser side sign in), `/[locale]/staff` role redirect, `signOut`, access disabled page, error mapping. Satisfies **AC-1**, **AC-2**, **AC-4**
5. Password page and `changeOwnPassword` (current password check, mark cleared with the secret key client). Satisfies **AC-8**
6. Admin shell (English, Arabic redirect) and agencies: list, create, rename, disable and enable with ban re sync. Satisfies **AC-5**, **AC-9**, **AC-14**
7. Staff: list, create agency login or admin (precondition checks, orphan cleanup), issue a temporary password, disable and enable with ban re sync. Satisfies **AC-6**, **AC-7**, **AC-10**
8. Audit log page with numbered paging, entity filter, actor names, Cairo time. Satisfies **AC-13**
9. Agency portal shell (English and Arabic) with own profile edit. Satisfies **AC-11**, **AC-14**
10. `npm run admin:create` script with host printout and `--production` confirmation; lint exceptions for the two scripts. Satisfies **AC-15**
11. Privacy and indexing: `password` in the PII scrubber, session recording off on staff pages, masking and capture exclusion for the temporary password, email, and phone, `noindex` on staff pages. Satisfies **AC-16**, **AC-17**
12. End to end: a wrapper starts local Supabase and injects its values into both `next build` and `next start` (process values take precedence over `.env` files); Playwright global setup refuses a non local Supabase URL and seeds with random per run passwords passed through process values only; each journey that changes data creates its own agency. Journeys: admin sign in, agency first sign in with forced change, disabled agency, Arabic portal, wrong role redirect. CI's e2e job uses the same wrapper. Satisfies **AC-1**, **AC-4**, **AC-8**, **AC-9**, **AC-14**
13. Docs: auth and roles section in `context/architecture.md`, auth guard conventions in `context/code-standards.md`, build plan position 02 wording (agencies now start here), owner steps in `context/progress-tracker.md`. Supports **AC-3**, **AC-15**

## Consequences

**Positive**:
- Disabling is immediate and enforced by the database, not by page code.
- Every later position gets row level security helpers and an audit pattern for free.
- No email dependency, so this position is unblocked today.

**Negative / tradeoffs**:
- Temporary passwords travel over WhatsApp until position 05; the forced change limits the risk, but the admin briefly knows each password, and an unused one stays valid until used.
- No self service reset until position 05: a forgotten password needs an admin.
- Admins sign in with a password only until two step login is added before gate G2.
- One login per agency means agencies share it internally; changing that later needs a migration.
- Changing a role means disabling and recreating the account.
- The ban lives in Supabase Auth, outside the database transaction, so a failed ban call needs a retry (reported, not silent).
- CI's e2e job gets slower because it now starts local Supabase.

**Neutral**:
- Admin screens are English only; the portal follows the public site's bilingual rules.
- The audit log grows forever during the pilot; retention is a post launch decision.

## Follow-up

- [ ] Position 05: email invites and self service password reset through Resend (both deferred here)
- [ ] Before gate G2: required authenticator app two step login for admins (add to `context/build-plan.md`)
- [ ] Owner: in the cloud project, turn off public sign ups and set minimum password length 12, verify with a publishable key sign up attempt, then run `npm run admin:create` against production
- [ ] Position 10 (tourist booking access): if it uses Supabase Auth magic links, revisit AC-3 (sign up off)
- [x] Open question Q20 (bilingual content): resolved 2026-10-07, content is English only in the pilot, so `name_ar` stays optional
- [ ] Gate G1 security review (`security-reviewer`) covers this position's RLS, guards, and secret key use
