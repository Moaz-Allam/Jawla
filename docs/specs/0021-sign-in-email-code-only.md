# 0021. The sign in email carries the code only

**Date**: 2026-12-11
**Status**: In Progress (owner: "continue then", 2026-12-11, after the recommendation)
**Branch**: `fix/code-email-without-link`
**Amends**: [spec 0012](0012-tourist-accounts.md) AC-4 and AC-6

> Amended by [spec 0029](0029-saved-cards-and-password-sign-in.md) (2026-12-23): an optional password beside the code.

## Summary

The spec 0020 security review (`docs/reviews/2026-12-10-0020-security-review.md`) found login CSRF.
Spec 0012's sign in email has the same gap:

1. Someone asks for a code with their own email.
2. They send you the email's one tap link.
3. Pressing "Sign in" signs you in to their account.

Since spec 0019, checkout books with the account's email, so your next booking, its emails, and its
link go to them. Spec 0012's review accepted this risk (I1) only because checkout read nothing from
a tourist session, and that is no longer true.

Unlike spec 0020's link, this page cannot name the account before signing in: Supabase's token says
nothing until it is spent.

The fix is to drop the link. The code only works when typed into the browser that asked for it, so
nobody can sign you in by sending you something.

What is lost is the tap. On phones it often opened a different browser anyway, and tourists who just
booked keep a tap: the confirmation email's button (spec 0020), which names the email first.

## Owner decisions (2026-12-11)

1. Remove the link from the "Send code" email and keep the code (recommended over binding the link to
   the browser that asked for it, which keeps the tap but adds more to build and test).
2. No notice email after a sign in from the confirmation email (recommended: it would mostly arrive
   right after the booker's own sign in; Settings already has "Sign out everywhere"). Revisit if
   support hears of a forwarded email being used.

## Acceptance criteria

- **AC-1 (the email)**: the sign in email (`touristSignInEmail`) holds the 8 digit code, "This code
  works for 10 minutes and only once.", and "If you did not ask for this, ignore this email."
  - No link, no button, no token, in English and Arabic.
  - The idempotency key is unchanged (`tourist-sign-in:<user id>:<sha256 prefix of the hashed
    token>`).
  - `prepareTouristSignIn` still returns the hashed token; only spec 0020's server side sign in uses
    it.
- **AC-2 (the old address)**: `/<locale>/bookings/sign-in` stays for links sent before the change
  (they lasted 10 minutes).
  - It reads no token and signs no one in.
  - It says "Sign in emails no longer have a link. Type the code from the email on the page where you
    asked for it, or ask for a new code.", with "Go to sign in" (`/sign-in`) and no button.
  - noindex, `Referrer-Policy: no-referrer`; a staff session goes to `/staff`.
  - The `token` parameter stays scrubbed from analytics and error reports, and stays out of `next`.
- **AC-3**: `SignInLink` and the `tourist_signed_in` method `link` are gone. The code
  (`method: "code"`) and spec 0020's button (`method: "booking_email"`) remain.

## Out of scope

- Supabase Auth CAPTCHA on its own `/otp` endpoint (Q28 c).
- Removing `/bookings/sign-in` entirely: it can go in a later cleanup, since no live email links to
  it.

## Tests

- Unit:
  - `email.test.ts`: the code email has no link or button in either language.
  - `send-code.test.ts`: the sent email holds neither the hashed token nor `/bookings/sign-in`.
- E2E `tourist-accounts.spec.ts` (390px, Arabic):
  - B's email has no link; B signs in with the code and sees none of A's bookings.
  - The old address shows the notice, has no button, sends no referrer, is noindex, and leads to
    `/ar/sign-in` still signed out.
  - The staff redirect from the old address stays covered.
