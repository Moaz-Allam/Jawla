# Security review: position 01 (spec 0002)

*2026-10-08 · `security-reviewer` (fresh context, read only) · branch `pos/01-staff-auth` at `fc27e01` · PR [#2](https://github.com/Moaz-Allam/Jawla/pull/2)*

Threat model: an attacker with the publishable key (it ships in the browser) calling Supabase REST and
Auth directly, possibly holding an agency session or a stale token after being disabled.

## Findings and resolution

| # | Severity | Finding | Resolution |
|---|---|---|---|
| 1 | Medium | `must_change_password` enforced only in the app: a temporary password (sent over WhatsApp, valid until used) gave full admin or agency access through the Data API, skipping the forced change. Later policies built on `my_agency_id()` would inherit the gap | **Fixed.** Migration `20261008122712_staff_password_mark`: `current_staff()` requires the mark cleared; `current_login()` / `my_login_id()` keep only the own staff row readable. pgTAP: marked admin and marked agency user read only their own row, no agencies, no audit, no writes |
| 2 | Medium | Audit page crash: a display name like `2026-10-07T12:00x` reached `Intl.DateTimeFormat` as an Invalid Date and threw, breaking `/admin/audit` (rule 7 visibility). Actor names come from the current display name, so a renamed account could pass as an admin or "system" | **Fixed.** Only `*_at` fields are formatted, and only when they parse (unit test with that string). The page shows the actor's recorded role under the name |
| 3 | Low | `secure_password_change = false`: any valid session can set a new password via `PUT /auth/v1/user` without the current one | **Deferred to G1.** Turning it on needs email reauthentication (position 05). Partly contained by #1: a marked or reset account gets no data until the mark is cleared |
| L1 | Low (likely) | GoTrue may check the ban before the password, so any password for a disabled email shows "access disabled", revealing it | **Kept, owner decision.** AC-2 explicitly requires the "access disabled" message for banned accounts |
| L2 | Low (likely) | Staff email enumeration via `/auth/v1/otp` (`create_user: false`) | **Deferred:** Supabase Auth CAPTCHA (Turnstile, owner step S10, position 04) |
| L3 | Low (likely) | The current password check signs in from Vercel's egress IPs, sharing one per IP Auth limit (30 per 5 min) across all staff | **Deferred:** fine at pilot scale; revisit with Q23 (rate limit store) |
| L4 | Low (likely) | Two concurrent enable/disable calls can leave the ban out of step with the database | **Deferred:** RLS still blocks data; recorded for G1 |
| L5 | Low (likely) | Session recording stopped after mount, so the first snapshot after client navigation into a staff page might be buffered | **Fixed:** `onRouterTransitionStart` stops PostHog and Sentry recording before a staff route renders; `StaffPrivacy` stays as a backstop |
| L6 | Low | Audit flooding through repeated profile edits (Free tier 500 MB) | **Deferred:** rate limits with Q23 |
| G1 | Guardrail | `--skip-build` reused any build, e.g. one with cloud values inlined | **Fixed:** build marker in `.next/`; `--skip-build` refuses without it |
| G2 | Guardrail | pgTAP only passed on an empty database (5 failures on a seeded one) | **Fixed:** counts scoped to fixtures; other admins disabled inside the guard test transaction. 104/104 on a seeded and on a fresh database |
| G3 | Guardrail | No test that issuing a temporary password revokes existing sessions | **Deferred to G1.** Contained by #1 (the account is marked, so its sessions get no data) |
| G4 | Note | Position 05: Auth SMTP enables `/recover` and magic links outside the app flow | Recorded for position 05 |
| G5 | Note | Position 10: `audit_actor_unknown` raises for signed in users without a staff row (tourist sessions) | Recorded for position 10 |

Also fixed while addressing these: forms submitted before hydration fell back to a native GET, which
would have put typed values (passwords on the login and password forms) in the URL. Every client
form now uses `method="post"` and keeps its submit button disabled until React hydrates.

## Checked and sound (reviewer)

RLS on all three tables, `anon` fully revoked, every policy `to authenticated`; no API deletes; audit
log select only, its sequence revoked, update/delete/truncate raise even for the owner; private
helpers `security definer` with empty `search_path`, schema not exposed; `caller_kind` cannot classify
an API caller as `system` without the secret key; guard trigger blocks every column an agency user may
not change, including future ones; last admin lock taken before a fresh count on update and cascade
delete; audit written in the same transaction with listed columns only; every exported server action
calls `requireStaff`/`requireAdmin` first; temporary passwords from `crypto.randomInt` (~93 bits), never
logged; secret key read only in `src/lib/supabase/admin.ts` plus the documented scripts; no open
redirect; every admin page checks access itself; CSRF covered by Next's server action origin check.
