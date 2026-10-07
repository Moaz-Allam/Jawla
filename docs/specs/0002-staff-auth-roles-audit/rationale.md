# 0002. Staff sign in, roles, and the audit log: rationale

*Decision record for [index.md](index.md): why the build spec looks the way it does.*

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

