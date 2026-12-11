# Security review: spec 0020 (sign in from the confirmation email, Explore destinations)

**Date**: 2026-12-10
**Reviewer**: `security-reviewer` agent (fresh context, adversarial, read only, Opus), run on
`feat/sign-in-from-confirmation-email` at 004da3a (PR #43) over `main` 18ba639
**Read**: `AGENTS.md`, `context/project-overview.md` §4, spec 0020, the migration
`20261210185324_booking_sign_in_link.sql`, pgTAP `160_booking_sign_in_link` and `005_api_functions`,
every changed `src/` file, `proxy.ts`, `next.config.ts`, `@supabase/ssr` and `auth-js` sources for the
server side `verifyOtp`, the G3 and showcase scripts
**Fixes**: the same branch, the commit after 1ce552e (all items below marked fixed)

## Confirmed

**Major: login CSRF, the victim signs in to the attacker's account and their next booking goes to
the attacker.**

- **Attack:**
  1. The attacker books any trip with their own email.
  2. They take the 1 hour link from their own confirmation email and send it to the victim.
  3. The victim presses the button. The page did not say which account it signs in to.
  4. The victim's browser now holds the attacker's tourist session, until sign out.
- **Why it matters:** since spec 0019, checkout books with the account's email and saves the typed
  phone to the account (`src/lib/bookings/actions.ts`, `account-details.ts`).
- **Result:** the victim's next booking emails, link, cancel requests, and a fresh sign in link all
  go to the attacker.
- **Old acceptance no longer holds:** spec 0012's review accepted login CSRF (I1) because "checkout
  reads nothing from a tourist session". That stopped being true with spec 0019. The older
  `/bookings/sign-in` link has the same gap.
- **Fixed:**
  - The page checks the link and names the email the button signs in with.
  - A device signed in with another email is refused instead of switched.
- **Open (owner's call, Q28):** the older link page cannot name the email before Supabase's token is
  spent.

## Likely

- **Minor: session ends up as the wrong tourist.** This is the first server side session. If tourist
  B's session is refreshed by `proxy.ts` in the same response as A's new cookie, which `Set-Cookie`
  wins is untested. **Fixed:** an existing tourist session is never replaced. Another email gets
  `other_account`. The same email only saves the details, with no new session.
- **Note: a staff session is replaced when the claims read fails.** `getTouristSession` returns
  `anonymous` on a passing `getClaims` fault. **Fixed:** a Supabase session cookie with unreadable
  claims is refused (`unavailable`).
- **Note: the link is spent before sign in can fail, and the message said "Please try again".**
  **Fixed:** the message now points to the email sign in (en, ar).

## Missing guardrails

- **Minor: a forwarded confirmation, used within the hour before its owner, gives a lasting
  session.** Not fixed. The page now names the email, and the link works once. A notice email after
  such a sign in is the owner's call (spec 0020 Out of scope).
- **Minor: the token stays in the address, history, and request logs.** **Fixed:** the email opens
  `/bookings/<reference>/sign-in/open`. It moves the token into the httpOnly cookie
  `[__Host-]leal_bsi_<reference>` and redirects to a clean page. The action reads the cookie only.
- **Note: the email shows the raw hours setting, while the token uses the clamped value.**
  **Fixed:** `bookingLinkHours()`.
- **Note: mail scanners that render pages and press buttons** would spend the link. Accepted by
  design.
- **Note: presses of an already used link were not counted.** **Fixed:** they count as failed checks.

## Checked and sound (reviewer)

- **HMAC:** 256 bit, constant time compare. It binds the booking id, the lowercased lead email, and
  the expiry. Its prefix is separate from every other use of `APP_HMAC_SECRET`.
- **Expiry:** checked on the server and in SQL.
- **Once only:** primary key with `on conflict do nothing` and `found`, so concurrent presses get
  true once. The cleanup never frees a live link.
- **Migration grants:** RLS on, no table grants, function service role only.
- **Uniform refusals:** every refusal looks the same, and failures are counted per hashed address
  before the booking is read.
- **Staff and unmarked users** get no session. The claims check covers the user id, the tourist
  mark, and the email. The `tourist_email` pin is untouched.
- **Server side `verifyOtp` then `getClaims` on one `@supabase/ssr` client:** the in-memory
  `setItems` is read first, so the new session is used for the rest of the request.
- **Refactor:** `sendTouristCode` is unchanged in behaviour.
- **Secrets:** `booking-link.ts` is `server-only`.
- **Email escaping:** every value in the email is escaped.
- **Logs:** they carry stages and codes only. Sentry and PostHog drop `token`.
- **Browser protections:** Next's server action origin check is on. `frame-ancestors 'none'`.
- **Resend:** a different payload under the same key is treated as sent.
- **G3 and showcase:** the scripts include the table.
