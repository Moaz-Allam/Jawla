# 0023. Staff sign in security

**Date**: 2026-12-12
**Status**: In Progress (owner: "yes add all of them add everything", 2026-12-12)
**Branch**: `claude/staff-login-1797096649`
**Amends**: [spec 0002](0002-staff-auth-roles-agencies-audit.md) (sign in runs on the server),
[spec 0011](0011-admin-two-step-login.md) (two step login also for agencies, recovery codes)

## Summary

The owner asked for a stronger sign in for staff (admins and agency logins):

1. Show or hide the password while typing.
2. "Forgot password?" for admins and agencies. A reset never skips the authenticator, never says
   whether an email has an account, and is rate limited.
3. Two step login for agencies when they want it: turn it on, enter the code at sign in, turn it off.
   It stays required for admins.
4. Recovery codes for anyone with two step login on, admins included.
5. A lock after repeated failed sign ins.
6. An email when a staff account signs in from a new device.
7. "Sign out of all other sessions".

## Owner decisions (2026-12-12)

1. All seven items, in one PR, with unit, pgTAP, and EN and AR e2e tests, CI green and a review; no
   merge without the owner.
2. Recommended options throughout (owner, 2026-12-12: "always do recommended options").

## Acceptance criteria

- **AC-1 (show password)**: every staff password field (sign in, change password, reset password)
  has a "Show password" button that switches the field between hidden and plain text. It is a real
  button with `aria-pressed` and a label that says what it does, in EN and AR. Showing never changes
  the value, the autocomplete hints, or what the form sends.
- **AC-2 (sign in on the server)**: the login form calls a server action, which signs in with
  Supabase Auth and sets the session cookies. It returns the same message for an unknown email and
  a wrong password (spec 0002 AC-2 unchanged).
- **AC-3 (lock)**: 5 failed sign ins for one email within 15 minutes lock that email's sign in until
  the window ends. Any email can be locked, staff or not, so the lock says nothing about whether
  an account exists. While locked, the form says so and how many minutes are left, and suggests
  "Forgot password?". One network address gets 30 attempts per 15 minutes. The first lock of a
  window sends the account, if it is an active staff login, a "sign in locked" email. Limits live in
  `platform.staffSignIn`.
  Supabase Auth's own endpoint still takes a password from anyone holding the public key, and
  Supabase's per address limits govern those calls. The lock covers our sign in page; the
  authenticator is what protects admins against a password guessed elsewhere.
- **AC-4 (forgot password)**: `/login/forgot` (EN and AR) asks for an email and a Turnstile check
  (action `staff_password_reset`). Rate limits: 10 per address and 3 per email per hour. Past those,
  the page always answers "If this email belongs to a staff account, we've sent a link" after a
  fixed time (`platform.staffPasswordReset.answerMs`). The rest happens afterwards in `after()`: an
  email goes out only when the address is an active staff login. A tourist, unknown, or disabled
  email gets nothing.
- **AC-5 (the reset email and link)**: the email (through `src/lib/email`, in the page's language)
  holds a link to `/login/reset#token=<hashed token>` from Supabase Auth's recovery link
  (`generateLink`, which sends nothing itself). It expires with Supabase's email link expiry (10
  minutes), works once, and says what to do if the staff member did not ask. The token sits in the
  fragment, so it never reaches server logs, and `token` is already scrubbed from analytics.
- **AC-6 (setting the new password)**: `/login/reset` asks for the new password twice (12 to 72
  characters, AC-1 toggle). A server action spends the token with Supabase Auth (`verifyOtp`, type
  `recovery`, on a client that keeps no cookies), checks the user is an active staff login, sets the
  password with the secret key, clears "must change password", ends every session of the user, and
  writes `staff.password_reset` to the audit log. It **never signs the browser in**. The page then
  sends the staff member to sign in with the new password, and the two step code follows as usual.
  A spent, expired, or wrong token says "This link has expired or was already used" with a link to
  ask again.
- **AC-7 (two step for agencies)**: the portal's profile page has a "Two step login" section. Off:
  "Turn on" opens `/account/two-step` to set up an authenticator, the same page admins use, now in
  EN and AR for agencies (admins stay English). On: the agency enters the code after the password at
  every sign in. The database enforces it: `private.current_staff()` returns nothing to a session
  below `aal2` for a login with a verified authenticator, so every agency policy and function refuses
  a password only session, not just the pages. "Turn off" (at `aal2`, agencies only) removes the
  authenticator and the recovery codes in one database call (`api.turn_off_two_step()`), audited as
  `staff.two_step_disabled`. Admins cannot turn it off.
- **AC-8 (recovery codes)**: right after setting up an authenticator, and from the profile or
  account page, staff at `aal2` can create 10 recovery codes (`api.create_recovery_codes()`, which
  replaces older ones and is audited as `staff.recovery_codes_created`). They are shown once, with
  Copy and Download. Only a hash is stored. On the code page, "Use a recovery code" takes one code
  (`api.use_recovery_code(code)`, 5 tries per 15 minutes per login). A right code is spent, and in
  the same transaction it removes the login's authenticators and remaining codes, ends the login's
  other sessions, and writes `staff.recovery_code_used`. An admin then sets up a new authenticator
  at once (required). An agency is told two step login is now off and can turn it on again.
- **AC-9 (new device email)**: after each sign in, a random device id in a long lived, http only
  cookie (`leal_staff_device`) is checked against the login's known devices (only a hash is
  stored, 20 per login). A device never seen before, on a login that has signed in before, triggers
  an email to that login: when it happened, the browser and system (from the user agent, roughly),
  and what to do if it wasn't them (reset the password, sign out other sessions). The very first
  sign in of a login sends nothing.
- **AC-10 (sign out other sessions)**: the portal profile page and the admin's account page have
  "Sign out of all other sessions". `api.end_my_other_sessions()` deletes every other session of the
  caller (their refresh tokens go with them) and writes `staff.other_sessions_ended`. Other admin
  sessions stop at once (`is_admin()` checks the session row). Other agency pages stop at once
  (`getStaffSession` now asks Supabase Auth for every staff login). A copied agency access token
  still works against the Data API until it expires (at most an hour).
- **AC-11 (no new leaks)**: no message, email, or log says whether an email has an account. Codes,
  tokens, recovery codes, and device ids are never logged or sent to analytics. Every new function
  revokes PUBLIC execute and is pgTAP tested. Every new string is in EN and AR (the admin area stays
  English only).

## Feature design

- **Migration `staff_sign_in_security`**:
  - `private.current_staff()`: also requires `aal2` when the login has a verified TOTP factor.
  - `private.guard_staff_two_step()`: applies to every role, not just admins.
  - `api.record_two_step_enrolled()`: open to any staff login at `aal2`.
  - Tables `private.staff_recovery_codes` and `private.staff_known_devices`: hashes only, no grants.
  - Functions `api.create_recovery_codes()`, `api.recovery_codes_left()`, `api.use_recovery_code(text)`,
    `api.turn_off_two_step()`, `api.end_my_other_sessions()`, `api.note_staff_device(text)` (user
    session) and `api.record_password_reset(uuid)` (service role).
- **Server**: `src/lib/auth/sign-in-actions.ts` (sign in, lock, new device), `src/lib/auth/reset.ts`
  and `reset-actions.ts` (forgot, reset), `src/lib/auth/security-actions.ts` (recovery codes, turn
  off, sign out others). Emails `staffResetEmail`, `staffNewDeviceEmail`, `staffLockedEmail` in
  `src/lib/email/templates.ts`.
- **Session**: `getStaffSession` lists factors for every staff login. `needsTwoStep` becomes "below
  aal2 and (admin, or has an authenticator)".
- **UI**: `PasswordField` (`src/components/ui/password-field.tsx`), the forgot and reset pages, the
  security section (`src/components/staff/security-settings.tsx`) on the portal profile and the
  admin account page, recovery code entry on the two step page. `proxy.ts` keeps `/ar/account/two-step`
  in Arabic (admins are sent to English by the page).

## Out of scope

- Passkeys, SMS codes, and more than one authenticator per login.
- A lock enforced inside Supabase Auth itself (its password hook is not on the Free plan).
- Tourist sign in, which has no password (spec 0012).
