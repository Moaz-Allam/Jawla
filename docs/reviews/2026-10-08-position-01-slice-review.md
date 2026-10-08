# Slice review: position 01 (spec 0002)

*2026-10-08 · `slice-reviewer` (fresh context, read only) · branch `pos/01-staff-auth` at `fc27e01` · PR [#2](https://github.com/Moaz-Allam/Jawla/pull/2)*

Verdict: **fix then merge.** No critical findings.

## Acceptance criteria

All 18 met or met with accepted pending owner steps, except **AC-9 partly met** (the UI retry after
`ban_sync_failed` couldn't be reached, see Major below). AC-3 cloud part and AC-15 production run were
pending owner actions at review time (AC-15 since done: first admin created and signs in on the
preview).

## Findings and resolution

| Severity | Finding | Resolution |
|---|---|---|
| Major | After `ban_sync_failed` the page re-renders in the new state, so the only button flips the change back (re-enables a just-disabled agency) instead of retrying the ban | **Fixed.** The form remembers the requested state and shows "Retry the sign in block", which posts the same request; the actions validate reason and confirmation only when a write is needed, so a retry needs neither and writes no second audit entry |
| Minor | `secure_password_change = false`: Auth API password change skips the current password | Deferred to G1 (needs email reauth, position 05); see security review #3 |
| Minor | `is_admin()` ignored `must_change_password` | **Fixed** (security review #1) |
| Minor | Issuing a temporary password may not revoke sessions | Deferred to G1; contained by the mark now being enforced in the database |
| Minor | An orphaned auth user (crash between create and insert, failed cleanup) blocks the email forever | Deferred: runbook for G1 (delete the auth user in the Supabase dashboard; signs ups are off so no other auth users exist until position 10) |
| Minor | `--skip-build` checked nothing | **Fixed** (build marker) |
| Minor | Script lint exception turned off all rule 4 rules | **Fixed:** only the secret key and Supabase client rules are lifted; payments/email door rules still apply |
| Minor | Shared per IP sign in limit for the current password check | Deferred: Q23 |
| Minor | Enabling an already enabled user of a disabled agency reported "enabled" | **Fixed:** returns `agency_disabled` |
| Minor | No default privilege revoke on `private` | **Fixed** in the new migration |
| Minor | Hard coded "Admin" strings | **Fixed:** `admin.nav.label`, `admin.metaTitle` |
| Minor | "Nothing was changed" not guaranteed in the generic error | **Fixed:** phrase removed |
| Scope | Branch carries vendored skills, a guard hook change, the re-plan docs, local analytics off | Kept on this branch (owner's call); listed in the PR description |

## Verification gaps and resolution

| Gap | Resolution |
|---|---|
| AC-18 not tested | **Added** `src/lib/actions/guards.test.ts`: every exported staff action refuses anonymous, inactive, agency (admin actions), and marked callers before any secret key use or write (30 cases); fails if a new action skips the check |
| Server actions using the secret key untested (orphan cleanup, ban retry, mark clearing order) | Deferred to G1 test debt |
| Two session race for the last admin (lock proven, ordering not) | Deferred to G1 |
| pgTAP: disabled admin's valid token writing; JWT without `sub` | Deferred to G1 |
| AC-9 ban failure and AC-16 recording off checked by hand only | Deferred to G1 |
