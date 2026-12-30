# 0023. Staff sign in security

**Date**: 2026-12-12
**Status**: Accepted (owner: "yes add all of them add everything", 2026-12-12; merged 2026-12-13 in PR #56; follow up in PR #57)
**Branch**: `claude/staff-login-1797096649`, follow up `claude/staff-lock-fixes-17971459857878`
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
  a wrong password (spec 0002 AC-2 unchanged). Review amendment: the form has a Turnstile check
  (action `staff_sign_in`), checked first. Supabase Auth's per address sign in limit now counts the
  server's address for every staff member, so scripted guessing must not reach it.
- **AC-3 (lock)**: 5 failed sign ins for one email from one network address within 15 minutes lock
  that email's sign in from that address until the window ends (review amendment: so a stranger
  cannot lock a staff member out of their own network); 50 failed sign ins for one email from all
  addresses lock it everywhere. A password reset (AC-6) clears both, and so does a temporary password
  from Admin → Staff (follow up, 2026-12-13). Any email can be locked, staff
  or not, so the lock says nothing about whether an account exists. While locked, the form says so
  and how many minutes are left, and suggests "Forgot password?". One network address gets 30
  attempts per 15 minutes, which also bounds parallel attempts that pass the lock check together.
  A browser the login signed in from before (its device cookie is a known device,
  `api.is_known_staff_device`) is held only by its own address's lock, never by the lock across
  addresses, so strangers on many networks cannot keep a staff member out of their own browser.
  A lock sends the account, if it is a staff login with access, a "sign in paused" email, at most
  once a day. Limits live in `platform.staffSignIn`.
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
  ask again. Review amendment: the new password form has its own Turnstile check (action
  `staff_password_set`) before the token reaches Supabase Auth. Ending the sessions and the audit entry get a second try; if both
  fail, the page still says the password is set (it is) and an alert (with the login's id, never its
  email) asks the team to end them. The
  reset then clears the email's sign in lock (`api.clear_staff_sign_in_lock`).
- **AC-7 (two step for agencies)**: the staff "Password and security" page (`/account/password`,
  linked from the portal and the admin area; review amendment: one page for both roles instead of the
  portal profile) has a "Two step login" section. Off:
  "Turn on" opens `/account/two-step` to set up an authenticator, the same page admins use, now in
  EN and AR for agencies (admins stay English). On: the agency enters the code after the password at
  every sign in. The database enforces it: `private.current_staff()` returns nothing to a session
  below `aal2` for a login with a verified authenticator, so every agency policy and function refuses
  a password only session, not just the pages. "Turn off" (at `aal2`, agencies only) removes the
  authenticator and the recovery codes in one database call (`api.turn_off_two_step()`), audited as
  `staff.two_step_disabled`. Admins cannot turn it off. The owner's reset script
  (`npm run admin:reset-two-step`) serves agency logins too, for an agency that lost its
  authenticator and its recovery codes.
- **AC-8 (recovery codes)**: right after setting up an authenticator, and from the Password and
  security page, staff at `aal2` can create 10 recovery codes (`api.create_recovery_codes()`, which
  replaces older ones and is audited as `staff.recovery_codes_created`). They are shown once, with
  Copy and Download. Only a hash is stored. On the code page, "Use a recovery code" takes one code
  (`api.use_recovery_code(code)`, 5 tries per 15 minutes per login, only at `aal1` and from a live
  session). A right code is spent, and in
  the same transaction it removes the login's authenticators and remaining codes, ends the login's
  other sessions, and writes `staff.recovery_code_used`. An admin then sets up a new authenticator
  at once (required). An agency is told two step login is now off and can turn it on again.
- **AC-9 (new device email)**: after each sign in, a random device id in a long lived, http only
  cookie (`leal_staff_device`) is checked against the login's known devices (only a hash is
  stored, 20 per login). A device never seen before, on a login that has signed in before, triggers
  an email to that login: when it happened, the browser and system (from the user agent, roughly),
  and what to do if it wasn't them (reset the password, sign out other sessions). The very first
  sign in of a login sends nothing.
- **AC-10 (sign out other sessions)**: the Password and security page has "Sign out of all other
  sessions". `api.end_my_other_sessions()` deletes every other session of the
  caller (their refresh tokens go with them) and writes `staff.other_sessions_ended`. Other admin
  sessions stop at once (`is_admin()` checks the session row). Other agency pages stop at once
  (`getStaffSession` now asks Supabase Auth for every staff login). A copied agency access token
  still works against the Data API until it expires (at most an hour), except for the two step
  functions (`private.two_step_staff()` checks the session row for every role; security review).
- **AC-11 (no new leaks)**: no message, email, or log says whether an email has an account. Codes,
  tokens, recovery codes, and device ids are never logged or sent to analytics. Every new function
  revokes PUBLIC execute and is pgTAP tested. Every new string is in EN and AR (the admin area stays
  English only).
- **AC-12 (staff email cap and security emails)** (review amendment): every staff email (sign in
  paused, reset link, new device, security change) goes through `src/lib/auth/staff-mail.ts`, which
  caps them across all staff where Resend sends (`platform.staffEmails`): notices (sign in paused,
  new device, security change) at 4 an hour and 8 a day, reset links separately at 3 an hour and 6 a
  day, so notices never use up the reset links; one login gets at most 3 notices a day, counted
  first, so no single login can use up everyone's. Admins' notices have their own budget (3 an hour,
  6 a day; follow up, 2026-12-13), so strangers and agency logins can never drop an admin's new
  device warning. With the tourist sign in cap (30 a day) and custom trips (20, spec 0033) that is at most 70 of the free plan's 100
  emails a day, so at least 30 are always left for booking emails (unit tested: the sum stays at or
  under 70). A reset, a password change (not the forced change of
  a temporary password), two step login turned on or off, a recovery code used, and recovery codes
  replaced (not the first ones after setup) each send the login a "security setting changed" email.
  A skipped email raises an alert; when reset links are used up, the owner can still issue a
  temporary password from Admin → Staff. Supabase Auth's own emails (its recovery and sign in code
  endpoints, through the same Resend account) are bounded only by Supabase's email rate limit, not
  by these caps.

## Feature design

- **Migration `staff_sign_in_security`**:
  - `private.current_staff()`: also requires `aal2` when the login has a verified TOTP factor.
  - `private.guard_staff_two_step()`: applies to every role, not just admins.
  - `api.record_two_step_enrolled()`: open to any staff login at `aal2`.
  - Tables `private.staff_recovery_codes` and `private.staff_known_devices`: hashes only, no grants.
  - Functions `api.create_recovery_codes()`, `api.recovery_codes_left()`, `api.use_recovery_code(text)`,
    `api.turn_off_two_step()`, `api.end_my_other_sessions()`, `api.note_staff_device(text)` (user
    session) and `api.record_password_reset(uuid)`, `api.clear_staff_sign_in_lock(text)`,
    `api.is_known_staff_device(text, text)` (service role). Helpers `private.two_step_staff()`
    (aal2, a verified factor, and a live session row for every role) and
    `private.current_factor_since(uuid)` (recovery codes count only from the current authenticator).
- **Migration `staff_sign_in_hardening`** (follow up, 2026-12-13, after the final security review):
  each user callable function above acts only on the caller's own login (none takes another login's
  id). `api.use_recovery_code(text)` and `api.note_staff_device(text)` also need a live session
  (`private.has_live_session(uuid)`), and a recovery code works only at `aal1` (the code step): at
  `aal2` a session could otherwise create codes and spend one to remove the authenticator, an
  admin's included. pgTAP: `181`.
- **Server**: `src/lib/auth/sign-in-actions.ts` (sign in, lock, new device),
  `src/lib/auth/reset-actions.ts` (forgot, reset), `src/lib/auth/security-actions.ts` (recovery
  codes, turn off, sign out others), `src/lib/auth/staff-mail.ts` (the email caps and the security
  change email), `src/lib/auth/staff-email.ts` (email normalising and hashing, the device cookie),
  `src/lib/auth/device.ts` (device ids and the rough browser and system). Emails `staffResetEmail`, `staffNewDeviceEmail`, `staffLockedEmail`,
  `staffSecurityChangedEmail` in `src/lib/email/staff-templates.ts`.
- **Session**: `getStaffSession` lists factors for every staff login. `needsTwoStep` becomes "below
  aal2 and (admin, or has an authenticator)".
- **UI**: `PasswordField` (`src/components/ui/password-field.tsx`), the forgot and reset pages, the
  security section (`src/components/staff/security-settings.tsx`) on `/account/password`, the
  recovery codes page (`/account/recovery-codes`, English only for admins like the two step page), recovery code entry on the two step page. `proxy.ts` keeps `/ar/account/two-step`
  in Arabic (admins are sent to English by the page).

## Accepted limits (review, 2026-12-12)

- Parallel wrong passwords that pass the lock check together are each counted, so a burst can
  overshoot the 5 by a few; the 30 per address limit bounds it.
- A copied agency access token works against the Data API until it expires (at most an hour), as
  in AC-10.
- Logins that signed in before this change get no new device email at their first sign in after
  it (no known device yet), as for any first sign in.
- A browser the login used before is held only by its own address's lock (5 wrong passwords per
  15 minutes), not by the cap across addresses; whoever holds such a browser (a shared office
  computer, a former employee's) still faces Turnstile, and the authenticator where it is on.
- `api.end_my_other_sessions()` and the two step functions need a live session row, so a copied
  token of an ended session cannot end the owner's fresh sessions.
- Someone who knows a staff email can use up its 3 reset requests an hour, or every staff
  member's reset links for the day; the owner then issues a temporary password from Admin → Staff,
  which also clears the lock. If the only admin is locked out of every browser it used before, the
  lock still ends with its 15 minute window once the wrong passwords stop.
- Whoever holds an agency session that passed the authenticator (`aal2`) can turn two step sign
  in off: from the Password and security page (audited, and the login is emailed) or through
  Supabase Auth's own factor removal endpoint, which Supabase allows at `aal2` (not audited, no
  email). Asking for a fresh code on the page would not stop the second; refusing it needs a trigger
  on Supabase Auth's own table (review, 2026-12-13: not done). Such a session already has the
  account; "Sign out of all other sessions" and a password reset end it.
- An agency without two step login whose password is stolen can have an authenticator turned on
  by whoever holds the password (a Supabase Auth rule: any session may set up its first factor); the
  login is emailed, and the owner's reset script removes it.
- Supabase Auth's per address limits (sign in, token checks) count this server's address for
  every caller. Turnstile on sign in and on the new password form keeps scripted calls off them;
  an owner step can raise those limits in the Supabase dashboard if staff ever hit them.
- A lost setup audit call (`staff.two_step_enrolled`) is written again by the admin layout
  (admins) or the Password and security page (agencies), the spec 0011 exception.
- Recovery codes count only when made after the current authenticator; both times come from the
  same Supabase project (Auth and the database), so clock skew between them is negligible.
- Recovery codes are stored as unsalted SHA-256 hashes of 50 random bits each, spent once and
  limited to 5 tries per 15 minutes.

## Out of scope

- Passkeys, SMS codes, and more than one authenticator per login.
- A lock enforced inside Supabase Auth itself (its password hook is not on the Free plan).
- Tourist sign in, which has no password (spec 0012).
