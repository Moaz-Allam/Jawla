# 0020. Sign in from the confirmation email, and "Explore destinations" with no trips

**Date**: 2026-12-10
**Status**: Accepted (merged 2026-12-10, PR #43; owner request and decisions 2026-12-10)
**Branch**: `feat/sign-in-from-confirmation-email`

## Summary

The owner asked (2026-12-10): "automatic login after first reservation and save the info for later
reservations; it should redirect to the homepage; in the profile page, if there are no trips
confirmed, add a button redirecting to the destinations".

Signing a guest in with the email they typed at checkout, without proof, would let anyone who types
someone else's address and pays for a cheap trip open that person's account, bookings, and saved
details (rule 9). So the sign in comes from the confirmation email, which only the address's owner
receives: one press on its button signs them in and saves the booking's details.

## Owner decisions (2026-12-10)

1. **How**: a "Sign in and save my details" button in the confirmation email (of the three options
   offered: a code on the confirmation page, a code before paying, a link in the email). It stops
   working after a set time, and "this does not prevent them from registering": the usual sign in
   (`/sign-in`, an emailed code) stays as it is, and an expired or used link points there.
2. **Where it lands**: the homepage, for this sign in only; the usual sign in keeps returning to the
   page it came from, or My bookings.
3. **Explore destinations**: on both My bookings and Settings, when no trip is confirmed and ahead.
4. Review: fresh slice and security reviews before the merge ("do pr checks and reviews for it").

## Security review changes (2026-12-10, before the merge)

The fresh security review (`docs/reviews/2026-12-10-0020-security-review.md`) found login CSRF
(major): someone books with their own email and sends you their link; pressing it signed you in to
their account without saying so, and since spec 0019 checkout books with the account's email, so
your next booking would go to them. Fixed: the page names the email the button signs in with, and
a device signed in with another email is refused instead of switched. Also: the token moves into an
httpOnly cookie at once and leaves the address; a session cookie whose claims cannot be read is
refused; a used link counts as a failed check; the email states the clamped hours; the failure
message points to the usual sign in instead of "try again". The slice review's points are folded in
too: saved name and nationality are kept as at checkout (spec 0019), the database allows five
minutes of clock difference, and focus moves to the failure after a press.

## Why not Supabase's own magic link in the email

Supabase Auth's link and code expire together after `otp_expiry` (600 seconds here, spec 0012), so
a Supabase link in the confirmation email would mostly be dead when opened, and lengthening it
would weaken every sign in code. The email carries our own signed link instead; Supabase makes a
fresh token only when the button is pressed, and the server spends it at once.

## Acceptance criteria

- **AC-1 (the email)**: the confirmation email (spec 0004 AC-29), in the booking's language, carries
  a "Sign in and save my details" button and a note: one press signs in with this email and saves
  the name, phone, and nationality for the next booking; it works once, within
  `platform.touristSignIn.bookingLinkHours` (1 hour, clamped to 1 to 24) of the email; after that,
  sign in with the email any time; only the recipient should use it. Both HTML and text versions;
  every value escaped (rule 11). The URL is `<appOrigin>/<locale>/bookings/<reference>/sign-in/open?
  token=<expiry>.<mac>`, `mac` = HMAC-SHA256(`APP_HMAC_SECRET`, `account-link:v1:<booking id>:<lead email
  lowercased>:<expiry>`), base64url. The token names neither the booking id nor the email and is
  never stored. A resent confirmation email carries a fresh link.
- **AC-2 (the page)**: `/sign-in/open` (a route, renders nothing) moves a well shaped, unexpired token
  into the httpOnly cookie `[__Host-]leal_bsi_<reference>` until the token's expiry (a bad one clears
  it) and redirects to `/bookings/<reference>/sign-in`, whose address carries no token. The page
  checks the link (as in AC-3 step 2, failures counted) and, when it is good, **names the email the
  button signs in with** above one button, so only a person pressing it uses the link (mail scanners
  only open pages). A device signed in with another email sees "This device is signed in with another
  email. Sign out from the account menu first, then open the link in your email again." and no
  button. A malformed, changed, or expired link shows "This link has expired or was already used. You
  can still sign in with your email" with a link to `/sign-in`, no button, and no email. Never
  indexed, `Referrer-Policy: no-referrer`, the `token` parameter scrubbed from analytics and error
  reports (existing list). A staff session goes to `/staff`.
- **AC-3 (pressing)**: `signInWithBookingLink` (server action; the token comes from the cookie
  only, never from the request):
  1. refuses a staff session (spec 0012 AC-10), a session cookie whose claims cannot be read, and a
     malformed or expired token without reading anything;
  2. checks the address's failed attempts first (`platform.bookingLinkFailureLimit`, the booking
     link's limit) and counts a failure when the booking is missing, was never confirmed, has no
     lead email, or the HMAC does not match (rule 9);
  3. refuses a device signed in with another email (`other_account`, nothing used);
  4. records the use in the database (`api.use_booking_sign_in_link`, service role only; true once
     per booking and expiry, so two presses at the same moment sign in once) and clears the cookie;
     a used link fails and counts; a device already signed in with the booking's email skips to AC-4;
  5. makes the tourist account if needed with the same rules as "Send code"
     (`prepareTouristSignIn`: staff emails and auth users without the tourist mark get no session;
     the account pins `tourist_email`);
  6. signs in on this device with the server's Supabase client (`verifyOtp` with the token Supabase
     just made) and keeps the session only if its claims are the prepared user, carry the tourist
     mark, and hold the booking's lead email; otherwise it signs that session out;
  7. sets the account's saved display currency cookie (spec 0016 AC-7).
  Supabase's verify limit is per address, so these server side sign ins share the server's; fine at
  pilot volume.
  Errors are reported with a stage and a code only, never the email, a token, or the details
  (rule 3). The migration `booking_sign_in_link` adds `public.booking_link_uses` (booking id,
  expiry, time used; no personal data; RLS on, no grants; cascades with the booking; rows a day past
  their expiry are dropped by the function) and the function, which accepts an expiry at most a day
  and five minutes ahead.
- **AC-4 (details)**: after the sign in, the booking's details are saved to the account
  (`save_my_details` under the new session) as checkout does for a signed in tourist (spec 0019
  AC-10): with nothing saved, the lead traveller's name, phone, and nationality; otherwise the saved
  name and nationality stay and the phone becomes the booking's. Nothing when the booking's details
  were erased or no longer pass the checkout rules. A failed save is logged and never stops the
  sign in.
- **AC-5 (landing)**: signed in, the browser goes to the homepage with the account menu showing.
  PostHog gets `tourist_signed_in` with `method: "booking_email"`, no personal data.
- **AC-6 (Explore destinations)**: My bookings shows "Explore destinations" (to `/destinations`)
  under the empty text, or under "You have no upcoming trips." when the list holds no trip that is
  confirmed and ahead; Settings shows a "Your trips" section with "No upcoming confirmed trips yet."
  and the same button in that case (a failed read shows nothing).
- **AC-7 (nothing else changes)**: the usual sign in, its emails, limits, and landing are unchanged;
  booking still needs no account (spec 0012 AC-1); the G3 wipe and the showcase erase include the
  new table.

## Out of scope

- Signing in on the confirmation page itself, or before paying.
- The older spec 0012 link page (`/bookings/sign-in`, 10 minutes) has the same login CSRF gap
  without naming the email (Supabase's token cannot be read before it is spent): closed by
  [spec 0021](0021-sign-in-email-code-only.md), which removes that link (owner 2026-12-11).
- A notice email after each sign in from the confirmation email (a forwarded email used within the
  hour, before its owner, gives a lasting session): not built (owner 2026-12-11, spec 0021
  decision 2; Settings has "Sign out everywhere").

## Tests

- Unit: the token (lifetime, shape, expiry, booking, email, secret, signed expiry), the action (every
  refusal, counting, once only, staff, wrong session signed out, details saved with the same client,
  failures reported without personal data), the email (button, note, escaping, Arabic plural),
  `sendBookingEmails` (the link for the booking, its expiry).
- pgTAP `160_booking_sign_in_link`: privileges, RLS, once only, unconfirmed and unknown bookings,
  expiry window, cleanup; `005_api_functions` lists the new function.
- E2E `booking-sign-in.spec.ts` (390px): a guest books; a staff browser opening the link goes to the
  admin; the email's link leaves the address, the page shows the email and no referrer, one press
  signs in on another device and lands home; Settings holds the details; the link fails a second
  time, and when changed, expired, or malformed (no button, no email); the usual sign in is offered;
  the tourist's events carry no token or details. Arabic: a tourist with no bookings sees "Explore destinations" on My bookings and Settings.
